import {
  applyMapping,
  assertConditionSupported,
  assertMappingSupported,
  matchesCondition,
  type MappingContext,
  type MappingSupport,
} from "../mapping";
import type {
  FeatureLifecycleOperation,
  JsonValue,
  PublicWebSocketFeatureInstructions,
  SymbolMetadataResolver,
  WebSocketOperation,
  WebSocketStep,
} from "../types/index";
import type { WebSocketFactory, WebSocketLike } from "../types/websocket";
import {
  BinaryFrameLimitError,
  binaryFrameDecoding,
  binaryFrameText,
} from "./binary-frame";
import { emitFrameOutput, type DirectFeatureOutput } from "./frame-output";

/**
 * `transport`: the connection could not open, errored or closed.
 * `contract`: the catalog instructions or a mapped frame cannot be handled by this client.
 */
export type DirectFeatureFailure = {
  kind: "transport" | "contract";
  reason: string;
};

export type DirectFeatureOptions = {
  instructions: PublicWebSocketFeatureInstructions;
  requestedFeatureCode: string;
  providerCode: string;
  input: JsonValue;
  createWebSocket: WebSocketFactory;
  symbolMetadata?: SymbolMetadataResolver;
  output: DirectFeatureOutput;
  onOpen: () => void;
  onFailure: (failure: DirectFeatureFailure) => void;
};

export function connectDirectFeature(
  options: DirectFeatureOptions
): () => void {
  const support: MappingSupport =
    options.symbolMetadata === undefined
      ? {}
      : { symbolMetadata: options.symbolMetadata };
  assertDirectInstructions(
    options.instructions,
    options.requestedFeatureCode,
    support
  );

  const { instructions } = options;
  const decoding = binaryFrameDecoding(
    instructions.connection.inbound_compression
  );
  const heartbeat = instructions.connection.heartbeat;
  // The provider's application ping is answered only while the heartbeat is enabled, as the
  // server's WebSocket client does.
  const applicationHeartbeat = heartbeat.enabled
    ? heartbeat.application_message
    : null;
  const socket = options.createWebSocket(instructions.connection.url);
  // A disabled heartbeat (null), or a server that sends no idle timeout, runs no idle check.
  const idleTimeoutMs = heartbeat.idle_timeout_ms ?? 0;
  let stopped = false;
  let activated = false;
  let failureReported = false;
  let connectTimer: ReturnType<typeof setTimeout> | undefined;
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  // Frames are handled in arrival order. A binary frame is decoded asynchronously, so the
  // frames after it wait in this queue until it is handled.
  let queuedFrames = 0;
  let frameQueue: Promise<void> = Promise.resolve();
  // Match conditions also read `$.context.lifecycle`, set once the subscribe requests are sent.
  let conditionContext = contextFor(
    support,
    options.providerCode,
    options.input
  );

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (connectTimer !== undefined) clearTimeout(connectTimer);
    if (heartbeatTimer !== undefined) clearInterval(heartbeatTimer);
    if (idleTimer !== undefined) clearTimeout(idleTimer);
    connectTimer = undefined;
    heartbeatTimer = undefined;
    idleTimer = undefined;

    // Requests go out only on an open socket. A socket that is still connecting is closed
    // when it opens, because closing it now makes the browser report a failed connection.
    if (socket.readyState !== 1) return;
    if (activated) {
      for (const operation of lifecycleOperations(instructions, "after")) {
        try {
          sendLifecycle(
            socket,
            instructions,
            support,
            options.providerCode,
            operation,
            options.input
          );
        } catch {
          // A request that cannot be built does not keep the socket open.
        }
      }
      for (const step of instructions.connection.logout_steps) {
        try {
          sendStep(
            socket,
            instructions,
            support,
            options.providerCode,
            options.input,
            step
          );
        } catch {
          // A request that cannot be built does not keep the socket open.
        }
      }
    }
    socket.close();
  };

  const fail = (kind: DirectFeatureFailure["kind"], reason: string) => {
    if (stopped || failureReported) return;
    failureReported = true;
    options.onFailure({ kind, reason });
  };

  // A session that delivers no frame, heartbeat replies included, for the idle timeout is
  // half-open: it is reported as a transport loss.
  const watchIdle = () => {
    if (idleTimeoutMs <= 0 || stopped || failureReported) return;
    if (idleTimer !== undefined) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimer = undefined;
      fail(
        "transport",
        `Direct provider WebSocket received no frame for ${idleTimeoutMs} ms`
      );
    }, idleTimeoutMs);
  };

  connectTimer = setTimeout(() => {
    if (!activated)
      fail("transport", "Direct provider WebSocket connection timed out");
  }, 10_000);

  socket.onopen = () => {
    if (stopped) {
      socket.close();
      return;
    }
    if (connectTimer !== undefined) clearTimeout(connectTimer);
    connectTimer = undefined;
    watchIdle();
    try {
      for (const step of instructions.connection.start_steps) {
        sendStep(
          socket,
          instructions,
          support,
          options.providerCode,
          options.input,
          step
        );
      }
      const lifecycle: JsonValue[] = [];
      for (const operation of lifecycleOperations(instructions, "before")) {
        lifecycle.push(
          sendLifecycle(
            socket,
            instructions,
            support,
            options.providerCode,
            operation,
            options.input
          )
        );
      }
      conditionContext = { ...conditionContext, lifecycle };
      activated = true;
      options.onOpen();
      heartbeatTimer = startHeartbeat(
        socket,
        instructions,
        support,
        options.providerCode,
        options.input
      );
    } catch (error) {
      fail("contract", errorMessage(error));
    }
  };

  const handleFrameText = (text: string) => {
    if (applicationHeartbeat) {
      if (text === applicationHeartbeat.response_message) return;
      if (text === applicationHeartbeat.request_message) {
        if (socket.readyState === 1)
          socket.send(applicationHeartbeat.response_message);
        return;
      }
    }

    let frame: JsonValue;
    try {
      frame = JSON.parse(text) as JsonValue;
    } catch {
      return;
    }

    for (const mapping of instructions.feature_operations) {
      if (mapping.match_condition) {
        try {
          if (
            !matchesCondition(mapping.match_condition, frame, conditionContext)
          )
            continue;
        } catch (error) {
          fail("contract", errorMessage(error));
          return;
        }
      }
      if (!mapping.output_mapping) continue;
      try {
        emitFrameOutput(
          options.output,
          mapping.output_mapping,
          frame,
          contextFor(support, options.providerCode, options.input)
        );
      } catch (error) {
        fail("contract", errorMessage(error));
        return;
      }
    }
  };

  const handleTextFrame = (text: string) => {
    if (
      new TextEncoder().encode(text).byteLength >
      instructions.connection.max_frame_bytes
    ) {
      fail(
        "contract",
        "Direct provider WebSocket frame exceeds the public feature limit"
      );
      return;
    }
    handleFrameText(text);
  };

  const handleBinaryFrame = async (frame: Blob) => {
    let text: string | undefined;
    try {
      text = await binaryFrameText(
        frame,
        decoding,
        instructions.connection.max_frame_bytes
      );
    } catch (error) {
      fail(
        error instanceof BinaryFrameLimitError ? "contract" : "transport",
        errorMessage(error)
      );
      return;
    }
    if (!stopped && text !== undefined) handleFrameText(text);
  };

  const enqueueFrame = (handle: () => void | Promise<void>) => {
    queuedFrames += 1;
    frameQueue = frameQueue
      .then(() => (stopped ? undefined : handle()))
      .catch((error) => fail("contract", errorMessage(error)))
      .finally(() => {
        queuedFrames -= 1;
      });
  };

  socket.onmessage = (event) => {
    if (stopped) return;
    // Every frame, text or binary, data or heartbeat, shows that the session is alive.
    watchIdle();
    if (typeof event.data === "string") {
      const text = event.data;
      if (queuedFrames === 0) handleTextFrame(text);
      else enqueueFrame(() => handleTextFrame(text));
      return;
    }
    const frame =
      event.data instanceof Blob
        ? event.data
        : event.data instanceof ArrayBuffer
          ? new Blob([event.data])
          : undefined;
    if (frame !== undefined) enqueueFrame(() => handleBinaryFrame(frame));
  };

  socket.onerror = () =>
    fail("transport", "Direct provider WebSocket connection failed");
  socket.onclose = () => {
    if (!stopped) fail("transport", "Direct provider WebSocket closed");
  };

  return stop;
}

function assertDirectInstructions(
  instructions: PublicWebSocketFeatureInstructions,
  requestedFeatureCode: string,
  support: MappingSupport
): void {
  if (
    instructions.kind !== "websocket" ||
    instructions.code !== requestedFeatureCode
  ) {
    throw new Error(
      "Public feature response does not match the requested WebSocket feature"
    );
  }
  if (new URL(instructions.connection.url).protocol !== "wss:") {
    throw new Error("Direct public subscriptions require WSS");
  }
  if (instructions.connection.frame_mode !== "text") {
    throw new Error(
      "Direct subscriptions currently support text WebSocket frames only"
    );
  }
  if (instructions.connection.has_on_message_rules) {
    throw new Error(
      "Catalog WebSocket message rules are not supported by this client version"
    );
  }

  for (const step of [
    ...instructions.connection.start_steps,
    ...instructions.connection.logout_steps,
  ]) {
    assertMappingSupported(step.input_mapping, support);
    findOperation(instructions, step.operation);
  }
  for (const operation of instructions.feature_operations) {
    findOperation(instructions, operation.websocket_operation_code);
    if (operation.match_condition)
      assertConditionSupported(operation.match_condition, support);
    if (operation.input_mapping)
      assertMappingSupported(operation.input_mapping, support);
    if (!operation.output_mapping) {
      throw new Error("Catalog feature operation has no output mapping");
    }
    assertMappingSupported(operation.output_mapping, support);
  }
  for (const operation of instructions.feature_lifecycle_operations) {
    findOperation(instructions, operation.websocket_operation_code);
    assertMappingSupported(operation.input_mapping, support);
  }

  const heartbeat = instructions.connection.heartbeat;
  if (heartbeat.operation !== null) {
    findOperation(instructions, heartbeat.operation);
    assertMappingSupported(heartbeat.input_mapping, support);
  }
  const applicationHeartbeat = heartbeat.enabled
    ? heartbeat.application_message
    : null;
  if (
    applicationHeartbeat &&
    new TextEncoder().encode(applicationHeartbeat.response_message).byteLength >
      instructions.connection.max_frame_bytes
  ) {
    throw new Error(
      "Catalog WebSocket heartbeat reply exceeds the connection frame limit"
    );
  }
}

function lifecycleOperations(
  instructions: PublicWebSocketFeatureInstructions,
  phase: FeatureLifecycleOperation["phase"]
): FeatureLifecycleOperation[] {
  return instructions.feature_lifecycle_operations
    .filter((operation) => operation.phase === phase)
    .sort((left, right) => left.sequence - right.sequence);
}

function startHeartbeat(
  socket: WebSocketLike,
  instructions: PublicWebSocketFeatureInstructions,
  support: MappingSupport,
  providerCode: string,
  input: JsonValue
): ReturnType<typeof setInterval> | undefined {
  const heartbeat = instructions.connection.heartbeat;
  if (!heartbeat.enabled || heartbeat.interval_ms <= 0) return undefined;

  return setInterval(() => {
    if (socket.readyState !== 1) return;
    try {
      if (heartbeat.message !== null) socket.send(heartbeat.message);
      else if (heartbeat.operation !== null) {
        sendOperation(
          socket,
          instructions,
          support,
          providerCode,
          heartbeat.operation,
          heartbeat.input_mapping,
          input
        );
      }
    } catch {
      socket.close();
    }
  }, heartbeat.interval_ms);
}

/** Sends the lifecycle request and returns the provider request that was sent. */
function sendLifecycle(
  socket: WebSocketLike,
  instructions: PublicWebSocketFeatureInstructions,
  support: MappingSupport,
  providerCode: string,
  operation: FeatureLifecycleOperation,
  input: JsonValue
): JsonValue {
  return sendOperation(
    socket,
    instructions,
    support,
    providerCode,
    operation.websocket_operation_code,
    operation.input_mapping,
    input
  );
}

function sendStep(
  socket: WebSocketLike,
  instructions: PublicWebSocketFeatureInstructions,
  support: MappingSupport,
  providerCode: string,
  input: JsonValue,
  step: WebSocketStep
): void {
  sendOperation(
    socket,
    instructions,
    support,
    providerCode,
    step.operation,
    step.input_mapping,
    input
  );
}

function sendOperation(
  socket: WebSocketLike,
  instructions: PublicWebSocketFeatureInstructions,
  support: MappingSupport,
  providerCode: string,
  operationCode: string,
  mapping: WebSocketStep["input_mapping"],
  input: JsonValue
): JsonValue {
  const operation = findOperation(instructions, operationCode);
  const output = applyMapping(
    mapping,
    input,
    contextFor(support, providerCode, input)
  );
  const serialized = JSON.stringify(output);
  if (
    new TextEncoder().encode(serialized).byteLength > operation.max_frame_bytes
  ) {
    throw new Error(
      "Catalog WebSocket request exceeds the operation frame limit"
    );
  }
  socket.send(serialized);
  return output;
}

function findOperation(
  instructions: PublicWebSocketFeatureInstructions,
  code: string
): WebSocketOperation {
  const operation = instructions.connection.operations.find(
    (candidate) => candidate.code === code
  );
  if (!operation)
    throw new Error(`Catalog WebSocket operation is unavailable: ${code}`);
  return operation;
}

function contextFor(
  support: MappingSupport,
  providerCode: string,
  input: JsonValue
): MappingContext {
  return { ...support, input, provider_code: providerCode, state: {} };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown WebSocket failure";
}

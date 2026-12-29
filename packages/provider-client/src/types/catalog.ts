import type { JsonValue } from "./json";

export type MappingRule = {
  target: string;
  source?: string;
  value?: JsonValue;
  operation?: string;
};

export type MappingContextRequest = {
  name: string;
  operation: string;
  input: JsonValue;
  mapping: MappingDocument;
  cache?: {
    mode: string;
    ttl_seconds: number;
    scope: string;
  } | null;
};

export type MappingDocument = {
  rules: MappingRule[];
  context?: MappingContextRequest[];
};

export type WebSocketFeatureSelector = {
  kind: "websocket";
  code: string;
  inst_type?: string;
};

export type FeatureOperation = {
  websocket_operation_code: string;
  input_mapping: MappingDocument | null;
  output_mapping: MappingDocument | null;
  router_key?: { request_program: string; frame_program: string } | null;
  match_condition?: string | null;
  match_priority: number;
};

export type FeatureLifecycleOperation = {
  phase: "before" | "after";
  sequence: number;
  websocket_operation_code: string;
  input_mapping: MappingDocument;
};

export type WebSocketOperation = {
  code: string;
  max_frame_bytes: number;
};

export type WebSocketStep = {
  operation: string;
  input_mapping: MappingDocument;
};

export type PublicWebSocketReconnectPolicy = {
  enabled: boolean;
  initial_backoff_ms: number;
  max_backoff_ms: number;
  /** Null means no attempt limit. */
  max_attempts: number | null;
};

/**
 * A text frame the provider sends as its ping and the text frame the client sends back, both
 * compared and sent as exact text after a binary frame is decompressed. A frame equal to
 * `response_message` is a heartbeat reply and carries no data. It applies only while the
 * heartbeat is enabled, as in the server's WebSocket client.
 */
export type PublicWebSocketApplicationHeartbeat = {
  request_message: string;
  response_message: string;
};

export type PublicWebSocketFeatureInstructions = {
  kind: "websocket";
  code: string;
  inst_type: string | null;
  feature_operations: FeatureOperation[];
  feature_lifecycle_operations: FeatureLifecycleOperation[];
  connection: {
    url: string;
    frame_mode: "text" | "binary";
    max_frame_bytes: number;
    /**
     * Compression of the provider's binary frames, as the catalog stores it (for example
     * `none`, `raw_deflate` or `gzip`). Binary frames are decompressed with it before they are
     * parsed; text frames are read as they are. A kind this client does not know makes the
     * feature unavailable for a direct connection.
     */
    inbound_compression: string;
    start_steps: WebSocketStep[];
    logout_steps: WebSocketStep[];
    has_on_message_rules: boolean;
    heartbeat: {
      enabled: boolean;
      interval_ms: number;
      operation: string | null;
      message: string | null;
      input_mapping: MappingDocument;
      /**
       * Silence after which the session counts as lost, the same limit the server's
       * WebSocket client applies. Null when the heartbeat is disabled.
       */
      idle_timeout_ms: number | null;
      /** The provider's application ping and the reply this client sends; null when there is none. */
      application_message: PublicWebSocketApplicationHeartbeat | null;
    };
    reconnect: PublicWebSocketReconnectPolicy;
    operations: WebSocketOperation[];
  };
};

export type PublicFeaturesRequest = {
  features: WebSocketFeatureSelector[];
};

export type PublicFeaturesResponse = {
  features: PublicWebSocketFeatureInstructions[];
};

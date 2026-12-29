export type SymbolMetadata = {
  /** Contract size from the symbol data; null when the symbol has none. */
  contract_size: number | null;
};

/** Returns the metadata of a symbol key, or undefined when the symbol is unknown. */
export type SymbolMetadataResolver = (
  symbolKey: string
) => SymbolMetadata | undefined;

interface ImportMetaEnv {
  /** Voting API base URL (Stage 2). When unset, the site uses the local mock API. */
  readonly PUBLIC_API_URL?: string;
  /** "true" publishes the site with a "Voting isn't open yet" message instead of the form. */
  readonly PUBLIC_VOTING_NOT_OPEN?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}

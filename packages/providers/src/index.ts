export { AUTOMATIC_READ_EXCLUDED, isManualReadOnly } from './automatic-reads.js';

export {
  defineCapabilities,
  metricAvailability,
  platformCapabilitiesSchema,
  mediaConstraintSchema,
  type MediaConstraint,
  type PlatformCapabilities,
} from './capabilities.js';

export {
  validateDraft,
  isConvertibleImageFormat,
  canEditPublished,
  composePublishedText,
  countCharacters,
  publishedTextFor,
  threadCountRangeFor,
  threadPartsFor,
  weightedLength,
  errorsOnly,
  type DraftMedia,
  type ValidationIssue,
  type ValidationResult,
  type ValidationSeverity,
  type VariantDraft,
} from './validation.js';

export {
  THREAD_BREAK,
  assignThreadMedia,
  readThreadMedia,
  type ThreadMediaItem,
  type ThreadMediaLimits,
  joinManualThread,
  readThreadProgress,
  resolveThreadDraft,
  splitIntoThread,
  splitIntoThreadCount,
  splitManualThread,
  threadCountRange,
  readThreadPosts,
  type ThreadCountRange,
  stripThreadBreaks,
  threadIsManual,
  withoutThreadMarker,
  threadFingerprint,
  threadMarker,
  threadNumbered,
  threadRequested,
  type Measure,
  type ThreadLink,
  type ThreadProgress,
} from './thread.js';

export { isThreadContinuation, missingThreadScopes } from './thread-publish.js';

export {
  ProviderErrorMap,
  classifyHttpStatus,
  normalizeUnknownError,
  parseRetryAfter,
  toAppError,
  type NormalizedProviderFailure,
  type ProviderErrorKind,
} from './errors.js';

export {
  CredentialCipher,
  safeEquals,
  type CredentialAad,
  type KeyResolver,
  type SealedValue,
} from './credential-cipher.js';

export {
  EXPIRY_MARGIN_MS,
  REFRESH_AHEAD_MS,
  asDueForRenewal,
  attemptRefresh,
  isExpired,
  mergeRefreshed,
  refreshIsDue,
  settleRenewal,
  type RefreshAttempt,
} from './credential-refresh.js';

export {
  assertCapability,
  capabilitiesFor,
  getProvider,
  isDevelopmentOnly,
  isSupported,
  registerProvider,
  resetRegistry,
  supportedPlatforms,
  tryGetProvider,
  videoFrameRateWindows,
  frameRateAcceptedAnywhere,
  type RegisterOptions,
} from './registry.js';

export type {
  AccountHealth,
  AuthorizationUrlInput,
  CallbackInput,
  ConnectedAccounts,
  DateRange,
  DecryptedCredential,
  DiscoveredAccount,
  ExternalPostRef,
  ExternalPostStatus,
  IssuedCredential,
  MetricSet,
  ProviderEvent,
  ConversationPage,
  ConversationParticipant,
  DirectConversation,
  DirectMessage,
  FetchConversationsInput,
  MessageAttachment,
  SendMessageInput,
  SendMessageResult,
  PublishContext,
  PublishMedia,
  PublishResult,
  RawWebhookRequest,
  ReconcileContext,
  ReconcileResult,
  RefreshOutcome,
  SocialProvider,
} from './types.js';

import type { ChallengeMethod, ChallengePurpose } from './challenge.types';

export interface ChallengePurposeDefinition {
  appScope: string;
  methods: readonly ChallengeMethod[];
  defaultMethod: ChallengeMethod;
  expirySeconds: Readonly<Record<ChallengeMethod, number>>;
  maxAttempts: number;
  identityManagementRequired: boolean;
  recentSessionRequired: boolean;
}

const emailMethods: readonly ChallengeMethod[] = ['otp', 'token'];
const tokenOnly: readonly ChallengeMethod[] = ['token'];

export const CHALLENGE_PURPOSE_REGISTRY = {
  'email-verification': {
    appScope: 'users:verify-email',
    methods: emailMethods,
    defaultMethod: 'otp',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    identityManagementRequired: false,
    recentSessionRequired: false,
  },
  'password-reset': {
    appScope: 'users:reset-password',
    methods: emailMethods,
    defaultMethod: 'otp',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    identityManagementRequired: true,
    recentSessionRequired: false,
  },
  'email-change': {
    appScope: 'users:change-email',
    methods: emailMethods,
    defaultMethod: 'otp',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    identityManagementRequired: true,
    recentSessionRequired: true,
  },
  'username-change': {
    appScope: 'users:change-username',
    methods: emailMethods,
    defaultMethod: 'otp',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    identityManagementRequired: true,
    recentSessionRequired: true,
  },
  'account-deletion': {
    appScope: 'users:delete-account',
    methods: tokenOnly,
    defaultMethod: 'token',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    identityManagementRequired: true,
    recentSessionRequired: true,
  },
  'account-recovery': {
    appScope: 'users:restore-account',
    methods: tokenOnly,
    defaultMethod: 'token',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    identityManagementRequired: false,
    recentSessionRequired: false,
  },
} satisfies Record<ChallengePurpose, ChallengePurposeDefinition>;

export function isChallengePurpose(value: string): value is ChallengePurpose {
  return Object.prototype.hasOwnProperty.call(CHALLENGE_PURPOSE_REGISTRY, value);
}

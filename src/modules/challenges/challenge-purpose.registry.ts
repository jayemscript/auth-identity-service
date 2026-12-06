import type { ChallengeMethod, ChallengePurpose } from './challenge.types';

export interface ChallengePurposeDefinition {
  methods: readonly ChallengeMethod[];
  defaultMethod: ChallengeMethod;
  expirySeconds: Readonly<Record<ChallengeMethod, number>>;
  maxAttempts: number;
  recentSessionRequired: boolean;
}

const emailMethods: readonly ChallengeMethod[] = ['otp', 'token'];
const tokenOnly: readonly ChallengeMethod[] = ['token'];

export const CHALLENGE_PURPOSE_REGISTRY = {
  'email-verification': {
    methods: emailMethods,
    defaultMethod: 'otp',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    recentSessionRequired: false,
  },
  'password-reset': {
    methods: emailMethods,
    defaultMethod: 'otp',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    recentSessionRequired: false,
  },
  'email-change': {
    methods: emailMethods,
    defaultMethod: 'otp',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    recentSessionRequired: true,
  },
  'username-change': {
    methods: emailMethods,
    defaultMethod: 'otp',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    recentSessionRequired: true,
  },
  'account-deletion': {
    methods: tokenOnly,
    defaultMethod: 'token',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    recentSessionRequired: true,
  },
  'account-recovery': {
    methods: tokenOnly,
    defaultMethod: 'token',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    recentSessionRequired: false,
  },
  'account-unlock': {
    methods: emailMethods,
    defaultMethod: 'otp',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    recentSessionRequired: false,
  },
} satisfies Record<ChallengePurpose, ChallengePurposeDefinition>;

export function isChallengePurpose(value: string): value is ChallengePurpose {
  return Object.prototype.hasOwnProperty.call(CHALLENGE_PURPOSE_REGISTRY, value);
}

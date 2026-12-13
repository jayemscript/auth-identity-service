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
const otpOnly: readonly ChallengeMethod[] = ['otp'];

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
  invitation: {
    methods: tokenOnly,
    defaultMethod: 'token',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    recentSessionRequired: false,
  },
  'passwordless-login': {
    methods: emailMethods,
    defaultMethod: 'otp',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    recentSessionRequired: false,
  },
  'device-verification': {
    methods: emailMethods,
    defaultMethod: 'otp',
    expirySeconds: { otp: 300, token: 900 },
    maxAttempts: 5,
    recentSessionRequired: false,
  },
  'totp-recovery': {
    methods: otpOnly,
    defaultMethod: 'otp',
    expirySeconds: { otp: 300, token: 300 },
    maxAttempts: 5,
    recentSessionRequired: false,
  },
} satisfies Record<ChallengePurpose, ChallengePurposeDefinition>;

export const AUTH_CHALLENGE_PURPOSES = ['passwordless-login', 'device-verification'] as const;

export function isAuthChallengePurpose(value: string): boolean {
  return (AUTH_CHALLENGE_PURPOSES as readonly string[]).includes(value);
}

export function isChallengePurpose(value: string): value is ChallengePurpose {
  return Object.prototype.hasOwnProperty.call(CHALLENGE_PURPOSE_REGISTRY, value);
}

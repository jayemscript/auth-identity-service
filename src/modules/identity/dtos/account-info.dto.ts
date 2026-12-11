export interface AccountInfoDto {
  userId: string;
  name: string;
  username: string | null;
  email: string | null;
  loginPhoneNumber: string | null;
  loginMethod: 'email' | 'phone';
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  loginPhoneVerified: boolean;
  loginPhoneVerifiedAt: string | null;
  status: string;
  createdAt: string;
}

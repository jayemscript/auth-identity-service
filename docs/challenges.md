CHALLENGES MODULE

identity scope challenge

make the variables only interfaces or constant

remove entirely the challenges.catalog

we are making it hard coded in application layer
as interface or constant etc.

we only gonna have challenges.instances
or add more usable tables
if we can




email-verification
 variables: {
    verificationUrl: "https://yourapp.com/verify?token=abc",
    userEmail: "user@example.com",
    userName: "John",                   // Optional
    appName: "Your App",               // Optional
    expirationMinutes: "60",           // Optional
  },

usage: Sends an email verification link to new users.

password-reset 
variables: {
    resetLink: "https://yourapp.com/reset?token=xyz",
    userEmail: "user@example.com",
    userName: "John",                   // Optional
    appName: "Your App",               // Optional
    expirationMinutes: "60",           // Optional
  },

usage: Sends a password reset link

email-change
usage: Confirms an email address change request.
  variables: {
    confirmationLink: "https://yourapp.com/confirm-email?token=abc",
    newEmail: "newemail@example.com",
    currentEmail: "oldemail@example.com",
    userName: "John",                   // Optional
    appName: "Your App",               // Optional
    expirationMinutes: "60",           // Optional
  },


delete-account
usage: Sends account deletion confirmation.

variables: {
    deletionLink: "https://yourapp.com/confirm-delete?token=abc",
    userEmail: "user@example.com",
    userName: "John",                   // Optional
    appName: "Your App",               // Optional
    expirationMinutes: "60",           // Optional
  },





OTP BASED

sign-in-otp
usage: Sends a one-time password for passwordless sign-in.

  variables: {
    otpCode: "123456",
    userEmail: "user@example.com",
    appName: "Your App",               // Optional
    expirationMinutes: "10",           // Optional
  },


verify-email-otp
usage: 	Sends an OTP code for email verification.
variables: {
    otpCode: "123456",
    userEmail: "user@example.com",
    appName: "Your App",               // Optional
    expirationMinutes: "10",           // Optional
  },

reset-password-otp
usage: Sends an OTP code for password reset.

 variables: {
    otpCode: "123456",
    userEmail: "user@example.com",
    appName: "Your App",               // Optional
    expirationMinutes: "10",           // Optional
  },





OPTIONAL challenges


invitation

usage: Sends an organization invitation. or workspace etc.

 variables: {
    inviteLink: "https://yourapp.com/invite?token=abc",
    inviterName: "John Smith",
    inviterEmail: "john@company.com",
    organizationName: "Acme Corp",
    role: "Member",
    appName: "Your App",               // Optional
    expirationDays: "7",               // Optional
  },


magic-link

usage: Sends a magic link for passwordless authentication.
 variables: {
    magicLink: "https://yourapp.com/auth/magic?token=abc",
    userEmail: "user@example.com",
    appName: "Your App",               // Optional
    expirationMinutes: "15",           // Optional
  },





// Clerk's development app is named "My Application"; every screen names Arthur instead.
const toArthur = "to continue to Arthur";

export const clerkLocalization = {
  signIn: {
    start: { title: "Sign in to Arthur", subtitle: "Welcome back. Sign in to open your server projects.", subtitleCombined: "Sign in or create an account for server projects." },
    password: { subtitle: toArthur },
    emailCode: { subtitle: toArthur },
    emailLink: { subtitle: toArthur },
    phoneCode: { subtitle: toArthur },
    emailCodeMfa: { subtitle: toArthur },
    phoneCodeMfa: { subtitle: toArthur },
    totpMfa: { subtitle: toArthur },
    backupCodeMfa: { subtitle: toArthur },
    alternativeMethods: { subtitle: toArthur },
    forgotPassword: { subtitle: toArthur },
  },
  signUp: {
    start: { title: "Create your Arthur account", subtitle: "Only needed for server projects." },
    continue: { subtitle: toArthur },
    emailCode: { subtitle: toArthur },
    phoneCode: { subtitle: toArthur },
  },
};

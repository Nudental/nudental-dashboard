export const checkTrustedDevice = async () => {
  globalThis.__pwHarness.otpChecks += 1;
  return globalThis.__pwHarness.otpResult ?? { trusted: true };
};

export const sendLoginOtp = () => { throw new Error('No challenge in password form tests'); };
export const verifyLoginOtp = sendLoginOtp;

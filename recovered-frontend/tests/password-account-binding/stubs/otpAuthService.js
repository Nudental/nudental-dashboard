export const checkTrustedDevice = async () => {
  globalThis.__pwHarness.otpChecks += 1;
  return globalThis.__pwHarness.otpResult ?? { trusted: true };
};

export const checkTrustedDevice = async () => {
  globalThis.__pwHarness.otpChecks += 1;
  return { trusted: true };
};

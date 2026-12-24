// A tab owns the single save slot through the last write on return to
// assignments. The browser also releases the lock if the document dies.
export async function claimOperation(): Promise<(() => void) | null> {
  if (!navigator.locks) return () => {};
  return new Promise(resolve => {
    void navigator.locks.request("breach-command.operation", { ifAvailable: true }, lock => {
      if (!lock) return resolve(null);
      return new Promise<void>(release => resolve(release));
    }).catch(() => resolve(null));
  });
}

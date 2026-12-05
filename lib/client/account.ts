// Whether someone has signed in on this browser. Only then does Arthur load Clerk's client.
const KEY = "arthur.account";

export const hasAccount = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};

export function setAccount(on: boolean) {
  try {
    if (on === hasAccount()) return;
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
    window.dispatchEvent(new Event("arthur:account"));
  } catch {
    /* storage unavailable */
  }
}

// WAI-ARIA radio group keyboard pattern for groups of role="radio" buttons: arrows move and select,
// Home/End jump, and only the checked radio is in the tab order (pair with radioTabIndex).
import type React from "react";

export function onRadioKeys(e: React.KeyboardEvent<HTMLElement>) {
  const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
  if (!keys.includes(e.key)) return;
  const radios = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([disabled])')];
  const i = radios.indexOf(document.activeElement as HTMLElement);
  if (i < 0 || !radios.length) return;
  e.preventDefault();
  const n = radios.length;
  const next = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % n : (i - 1 + n) % n;
  radios[next]!.focus();
  radios[next]!.click();
}

export const radioTabIndex = (checked: boolean) => (checked ? 0 : -1);

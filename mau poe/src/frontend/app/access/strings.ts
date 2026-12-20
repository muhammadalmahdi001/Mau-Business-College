/** Words for role-based access and navigation fallbacks. Keys start with ax. */
export const enAccess = {
  "ax.denied.title": "This screen is not part of your workspace",
  "ax.denied.why": "It belongs to the {role} workspace, and your current role does not include it.",
  "ax.denied.why_many":
    "It belongs to the {roles} workspaces, and your current role does not include it.",
  "ax.denied.switch": "Open it as {role}",
  "ax.denied.home": "Go to my home screen",
  "ax.denied.ask":
    "If you need this screen, ask your administrator to add the role to your account.",
  "ax.denied.mine": "Screens in your workspace",
  "ax.nf.title": "We could not find that page",
  "ax.nf.why": "The link may be old, or the page may have moved.",
  "ax.nf.pick": "Try one of these instead",
  "ax.nf.home": "Go to my home screen",
  "ax.redirecting": "Opening the right screen…",
} as const;
export const swAccess: Record<string, string> = {
  "ax.denied.title": "Skrini hii si sehemu ya nafasi yako ya kazi",
  "ax.denied.why": "Ni ya nafasi ya kazi ya {role}, na jukumu lako la sasa halijumuishi.",
  "ax.denied.why_many": "Ni ya nafasi za kazi za {roles}, na jukumu lako la sasa halijumuishi.",
  "ax.denied.switch": "Ifungue kama {role}",
  "ax.denied.home": "Nenda skrini yangu ya mwanzo",
  "ax.denied.ask": "Ukihitaji skrini hii, mwombe msimamizi aongeze jukumu kwenye akaunti yako.",
  "ax.denied.mine": "Skrini za nafasi yako ya kazi",
  "ax.nf.title": "Hatukupata ukurasa huo",
  "ax.nf.why": "Kiungo kinaweza kuwa cha zamani, au ukurasa umehamishwa.",
  "ax.nf.pick": "Jaribu mojawapo ya hizi badala yake",
  "ax.nf.home": "Nenda skrini yangu ya mwanzo",
  "ax.redirecting": "Inafungua skrini sahihi…",
};

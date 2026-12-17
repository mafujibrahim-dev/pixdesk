/**
 * All UI text lives here so a Bangla file (bn.ts) can be added later with the same shape.
 */
export const en = {
  app: {
    name: "PixDesk",
    tagline: "Freelance business OS",
  },
  nav: {
    dashboard: "Dashboard",
    myDay: "My Day",
    clients: "Clients",
    projects: "Projects",
    calendar: "Calendar",
    invoices: "Invoices",
    payments: "Payments",
    expenses: "Expenses",
    analytics: "Analytics",
    settings: "Settings",
  },
  header: {
    search: "Search…",
    searchShortcut: "Ctrl K",
    quickAdd: "Quick add",
    timer: "No timer running",
    notifications: "Notifications",
    toggleTheme: "Toggle theme",
    openMenu: "Open menu",
    signOut: "Sign out",
    comingSoon: "Coming in Phase 1",
  },
  auth: {
    signInTitle: "Sign in to PixDesk",
    email: "Email",
    password: "Password",
    signIn: "Sign in",
    signingIn: "Signing in…",
    invalid: "Email or password is incorrect.",
    tooMany: "Too many attempts. Try again in {seconds} seconds.",
    mfaTitle: "Two-factor code",
    mfaHelp: "Enter the 6-digit code from your authenticator app.",
    code: "Code",
    verify: "Verify",
    verifying: "Verifying…",
    invalidCode: "That code did not work. Try the next one.",
    setupTitle: "Set up two-factor authentication",
    setupHelp:
      "Scan this QR code with an authenticator app (Google Authenticator, 1Password, Authy), then enter the 6-digit code it shows.",
    setupSecret: "Can't scan? Enter this key manually:",
    notAllowedTitle: "Access denied",
    notAllowedBody: "This app is private. Your account is not allowed to sign in.",
    backToLogin: "Back to sign in",
  },
  empty: {
    dashboard: {
      title: "Your day starts here",
      body: "Add a client to see your pipeline, tasks and money at a glance.",
      cta: "+ Add your first client",
    },
    myDay: {
      title: "Nothing planned for today",
      body: "Tasks due today and follow-ups will show up here.",
      cta: "+ Create your first task",
    },
    clients: {
      title: "No clients yet",
      body: "Track leads from Upwork, Fiverr, LinkedIn and referrals in one pipeline.",
      cta: "+ Add your first client",
    },
    projects: {
      title: "No projects yet",
      body: "Projects hold tasks, checklists, updates and revisions.",
      cta: "+ Create your first project",
    },
    calendar: {
      title: "Calendar is empty",
      body: "Deadlines, follow-ups and payment due dates will appear here.",
      cta: "+ Create your first project",
    },
    invoices: {
      title: "No invoices yet",
      body: "Create invoices from projects, time or retainers.",
      cta: "+ Create your first invoice",
    },
    payments: {
      title: "No payments logged",
      body: "See gross, fees, FX and net BDT for every payment.",
      cta: "+ Log your first payment",
    },
    expenses: {
      title: "No expenses yet",
      body: "Track tools, hosting and ad spend per client or overall.",
      cta: "+ Add your first expense",
    },
    analytics: {
      title: "Not enough data yet",
      body: "Revenue, win rate and profit charts appear once you log clients and payments.",
      cta: "+ Add your first client",
    },
    settings: {
      title: "Settings",
      body: "Timezone, work week, currencies, lead sources and statuses will be editable here.",
      cta: "Open general settings",
    },
  },
  common: {
    phaseNote: "This section is built in a later phase.",
  },
} as const;

export type Messages = typeof en;

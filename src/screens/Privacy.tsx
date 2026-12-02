export function Privacy() {
  return (
    <main className="doc">
      <p>
        <a href="#/">← Back to the app</a>
      </p>
      <h1>Privacy policy and terms of use</h1>
      <p className="notice warn small">
        Draft for review. This text has not been checked by a lawyer yet.
      </p>

      <h2>Who we are</h2>
      <p>
        King of the Hill is made by an individual developer, first for personal use and use by friends. Anyone is
        welcome to use it.
      </p>

      <h2>What we store</h2>
      <ul>
        <li>
          <strong>Your account:</strong> your email address and a scrambled (hashed) version of a key made from your
          password. We never receive your actual password.
        </li>
        <li>
          <strong>What you enter:</strong> contacts, notes, coffee meetings and settings. These are{' '}
          <strong>encrypted on your device before they are sent</strong>. We store only the encrypted version and cannot
          read it. Nobody else can either, without your password or recovery code.
        </li>
      </ul>
      <p>
        We only collect what you type into the app. Contacts you add may include other people's details (names, emails,
        phone numbers). Please only add information you are allowed to keep, and follow your office's rules about
        storing work contacts.
      </p>

      <h2>Where it is stored</h2>
      <p>
        Data is stored with our database provider, Supabase, on servers in the United States, and the app is served by
        GitHub Pages. Your data is not sold, shared or used for advertising. Your contacts are never sent to any AI
        service.
      </p>

      <h2>Cookies and tracking</h2>
      <p>
        No advertising, analytics or tracking. The app saves only what it needs to work on your device: your sign-in
        session and, if you choose "stay signed in", a locked copy of your encryption key.
      </p>

      <h2>Security</h2>
      <ul>
        <li>All connections are encrypted (HTTPS).</li>
        <li>Your saved data is end-to-end encrypted (AES-256). The key is protected by your password.</li>
        <li>Each account can only access its own data.</li>
        <li>
          If you forget your password <em>and</em> lose your recovery code, your data cannot be recovered by anyone,
          including us. Keep your recovery code and consider downloading backups.
        </li>
      </ul>

      <h2>Your rights</h2>
      <ul>
        <li>You can download all your data at any time (Settings → Backup and transfer).</li>
        <li>
          You can delete your account and all associated data at any time (Settings → Delete my account). Deletion is
          immediate and permanent.
        </li>
        <li>We will email you if this policy changes.</li>
      </ul>

      <h2>Terms of use</h2>
      <p>
        <strong>Purpose:</strong> to help Hill staffers and government-adjacent workers keep track of their information
        and help with daily tasks. News, floor and bill summaries are provided for convenience and may contain errors;
        check original sources.
      </p>
      <p>
        <strong>Not allowed:</strong> illegal activity, harassment or abusive content, security breaches or malware,
        disrupting the app's performance, and theft of intellectual property.
      </p>
      <p>
        <strong>Monitoring:</strong> administrators may review suspicious account activity (such as unusual traffic),
        issue warnings, or suspend or close accounts that break these terms. Administrators cannot read your encrypted
        contacts or notes.
      </p>

      <h2>Contact</h2>
      <p>
        Report problems or abuse to <a href="mailto:lukeprojectinquiries@gmail.com">lukeprojectinquiries@gmail.com</a>.
      </p>
    </main>
  );
}

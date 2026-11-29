import { Link } from 'react-router-dom';

const supportEmail = 'sagex3desk@gmail.com';

function LegalLayout({ title, children }) {
  return (
    <main className="min-h-screen bg-slate-100 px-4 py-8 text-slate-800 dark:bg-slate-950 dark:text-slate-100 sm:py-12">
      <article className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-10">
        <header className="border-b border-slate-200 pb-6 dark:border-slate-800">
          <Link to="/login" className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#171717] text-xs font-extrabold text-[#C6F36B]">X3</span>
            Sage X3 Desk
          </Link>
          <h1 className="mt-5 text-3xl font-bold tracking-tight text-slate-950 dark:text-white">{title}</h1>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Effective date: November 29, 2026</p>
        </header>
        <div className="mt-7 space-y-7 text-sm leading-6 text-slate-700 dark:text-slate-300">{children}</div>
        <footer className="mt-10 flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-200 pt-5 text-sm dark:border-slate-800">
          <Link to="/about" className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">About</Link>
          <Link to="/privacy" className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">Privacy Policy</Link>
          <Link to="/terms" className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">Terms of Service</Link>
          <Link to="/login" className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">Sign in</Link>
        </footer>
      </article>
    </main>
  );
}

function Section({ title, children }) {
  return (
    <section>
      <h2 className="text-base font-bold text-slate-950 dark:text-white">{title}</h2>
      <div className="mt-2 space-y-3">{children}</div>
    </section>
  );
}

export function PrivacyPolicyPage() {
  return (
    <LegalLayout title="Privacy Policy">
      <p>
        Sage X3 Desk is a team operations, ticketing, deployment, and mailbox-intake workspace. This policy explains how the service handles personal information when a workspace uses the application or connects a Gmail mailbox.
      </p>

      <Section title="Information we process">
        <p>We process account and workspace information such as name, work email address, role, profile details, authentication details, activity records, tickets, tasks, comments, time entries, and files that users add to the workspace.</p>
        <p>When an administrator connects Gmail, the service processes the connected mailbox address, OAuth access and refresh tokens, message headers, sender and recipient details, message content, labels, attachments, and message history identifiers needed to synchronize and manage email-driven work.</p>
      </Section>

      <Section title="How information is used">
        <p>We use information to provide the workspace, authenticate users, manage roles and permissions, create and update tickets, match replies to existing work, send authorized replies, maintain audit and security records, and operate the email inbox integration.</p>
        <p>Mailbox automation is controlled by the workspace administrator. Depending on the selected rules, the service can create tickets for incoming messages, attach files to tickets, append replies to matching tickets, or send uncertain messages for manual review.</p>
      </Section>

      <Section title="Google user data and Gmail access">
        <p>The Gmail integration requests access only after an administrator chooses to connect a mailbox. It uses Gmail access to read and process messages for the configured workspace and to create or send replies when the workspace uses that feature.</p>
        <p>Google user data is not sold, used for advertising, or used to build advertising profiles. Access is limited to the functions described in this policy and is available only to authorized workspace users and service components that operate the integration.</p>
        <p>Sage X3 Desk&apos;s use and transfer of information received from Google APIs complies with the Google API Services User Data Policy, including the Limited Use requirements.</p>
      </Section>

      <Section title="AI-assisted email analysis">
        <p>If an administrator enables email analysis, message content may be sent to the workspace&apos;s locally hosted Ollama service to classify or summarize the message and help route it for review. The service is optional and can be disabled in mailbox automation settings.</p>
      </Section>

      <Section title="Storage and security">
        <p>OAuth credentials are stored encrypted. Email messages, workspace records, and attachments are stored in the workspace database and configured file storage so that authorized users can review and act on them. Access is controlled through authenticated accounts, roles, and permissions.</p>
      </Section>

      <Section title="Sharing">
        <p>We do not sell personal information. Information is shared within the applicable workspace with users authorized by its administrators. Information may also be processed by infrastructure providers that host or transmit the service solely to operate it, and where disclosure is required by law.</p>
      </Section>

      <Section title="Retention, disconnection, and deletion">
        <p>Workspace information is retained for as long as the workspace keeps it or as needed to operate, secure, and document the service. Disconnecting a mailbox stops Gmail access and clears stored OAuth credentials. Previously imported email records and attachments remain in the workspace until they are deleted under the workspace&apos;s retention practices.</p>
        <p>For access, correction, deletion, or Gmail-data requests, contact the workspace administrator or email <a className="text-indigo-600 hover:underline dark:text-indigo-400" href={`mailto:${supportEmail}`}>{supportEmail}</a>.</p>
      </Section>

      <Section title="Changes and contact">
        <p>We may update this policy when the service or applicable requirements change. The current version is posted on this page. Questions can be sent to <a className="text-indigo-600 hover:underline dark:text-indigo-400" href={`mailto:${supportEmail}`}>{supportEmail}</a>.</p>
      </Section>
    </LegalLayout>
  );
}

export function AboutPage() {
  return (
    <LegalLayout title="Sage X3 Desk">
      <p>Sage X3 Desk is a centralized workspace for Sage X3 team operations, ticketing, task management, deployments, and email-based support intake.</p>

      <Section title="What the service does">
        <p>Authorized teams use Sage X3 Desk to capture work requests, manage tickets and tasks, coordinate deployments, keep activity records, and report on operational work.</p>
        <p>Administrators can optionally connect a Gmail or Google Workspace mailbox. The integration reads messages for the configured workspace, routes them into ticket workflows, retains relevant attachments, and can send replies when the workspace uses that feature.</p>
      </Section>

      <Section title="Gmail data">
        <p>Gmail access is requested only after an administrator elects to connect a mailbox. The integration is used to process support and operational email for that workspace. It is not used for advertising or sold to third parties.</p>
      </Section>

      <Section title="Learn more">
        <p>Read our <Link className="text-indigo-600 hover:underline dark:text-indigo-400" to="/privacy">Privacy Policy</Link> for how information is handled and our <Link className="text-indigo-600 hover:underline dark:text-indigo-400" to="/terms">Terms of Service</Link> for the conditions governing use.</p>
      </Section>
    </LegalLayout>
  );
}

export function TermsOfServicePage() {
  return (
    <LegalLayout title="Terms of Service">
      <p>These Terms govern use of Sage X3 Desk. By creating an account, accessing a workspace, or connecting a mailbox, you agree to these Terms on behalf of yourself and, where applicable, the organization you represent.</p>

      <Section title="The service">
        <p>Sage X3 Desk provides tools for team operations, ticketing, tasks, deployments, reporting, and connected-mailbox workflows. Features and availability may change as the service develops.</p>
      </Section>

      <Section title="Accounts and workspace administration">
        <p>You must provide accurate account information, keep credentials secure, and use the service only through authorized accounts. Workspace administrators manage user access, roles, mailbox connections, automation rules, and retained workspace content.</p>
      </Section>

      <Section title="Connected mailboxes">
        <p>You may connect only a mailbox that you are authorized to access and authorize for the workspace. You are responsible for reviewing mailbox automation settings, including ticket creation, reply handling, attachment processing, and AI-assisted analysis. You may disconnect a mailbox at any time from Email Integrations.</p>
      </Section>

      <Section title="Acceptable use">
        <p>You may not use the service to violate law, infringe rights, interfere with the service, bypass access controls, upload malicious content, access another person&apos;s mailbox or workspace without authorization, or send unauthorized or deceptive messages.</p>
      </Section>

      <Section title="Your content">
        <p>You retain responsibility for the content you add to the service, including messages and attachments imported from connected mailboxes. You grant Sage X3 Desk the limited permission necessary to host, process, display, secure, and transmit that content to provide the service for your workspace.</p>
      </Section>

      <Section title="Service availability and limits">
        <p>The service is provided on an availability basis and may occasionally be unavailable for maintenance, updates, infrastructure issues, or events beyond reasonable control. You should maintain copies and retention practices appropriate to your organization&apos;s needs.</p>
      </Section>

      <Section title="Suspension and termination">
        <p>Access may be suspended or ended where needed to protect the service, users, data, or legal compliance. A workspace administrator may remove user access or disconnect a mailbox at any time.</p>
      </Section>

      <Section title="Changes and contact">
        <p>We may revise these Terms by posting an updated version here. Continued use after an update takes effect means you accept the revised Terms. Questions can be sent to <a className="text-indigo-600 hover:underline dark:text-indigo-400" href={`mailto:${supportEmail}`}>{supportEmail}</a>.</p>
      </Section>
    </LegalLayout>
  );
}

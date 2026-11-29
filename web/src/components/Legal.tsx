import type { ReactNode } from "react";

// Keep these pages true to the code. Update them, and the date, when the app stores, logs, sends or contacts anything new.
const UPDATED = "29 November 2026";
const ISSUES = "https://github.com/Mramaran/maskline/issues";

/** Opens in a new tab: leaving the chat page clears the conversation and any paid question waiting for a retry. */
function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-foot">
      <p>
        <strong>Hackathon demo, not a commercial product.</strong> Built only for QoreChain's Build Before Q-Day hackathon. It runs on a test
        network, and test QOR has no monetary value. Masking can miss details and AI answers can be wrong, so use made-up data only.
      </p>
      <p className="site-foot-links">
        <Out href="/terms">Terms and conditions</Out>
        <Out href="/privacy">Privacy policy</Out>
      </p>
    </footer>
  );
}

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="legal">
      <h1>{title}</h1>
      <p className="muted small">Last updated {UPDATED}</p>
      {children}
    </main>
  );
}

function Contact() {
  return (
    <>
      <h2>Contact</h2>
      <p>
        Maskline is run by its hackathon developer, GitHub user Mramaran. Open an issue at <Out href={ISSUES}>github.com/Mramaran/maskline</Out>.
        Issues may be public, so don't include personal details, chat text or transcripts.
      </p>
    </>
  );
}

export function TermsPage() {
  return (
    <LegalPage title="Terms and conditions">
      <p className="legal-note">
        <strong>Disclaimer:</strong> Maskline was built only for QoreChain's Build Before Q-Day hackathon. It is an experimental demo, not a
        commercial product or service. Don't use it for real client, business or personal data.
      </p>
      <p>By using this demo, you agree to these terms. If you don't agree, please don't use it.</p>

      <h2>1. What this is</h2>
      <p>
        Maskline hides personal details in your browser, sends the masked text to an AI, and records each paid question on the QoreChain testnet.
        It is offered for hackathon judging, testing and learning. It may change, reach its usage limits, stop working or be taken down at any
        time without notice.
      </p>
      <p>
        Maskline is an independent hackathon entry. QoreChain, QoreX, Vercel, OpenRouter, TypeSafe and the AI model providers don't endorse it.
      </p>

      <h2>2. Who can use it</h2>
      <p>
        You must be at least 18 and allowed to use AI and blockchain test services where you live. You are responsible for following the laws
        and work rules that apply to you.
      </p>

      <h2>3. Use made-up data only</h2>
      <p>
        Masking is automatic and can miss names, addresses and other details. Amounts, some business names and other context can stay visible
        and may still identify someone. Always check the preview before you send. Don't enter real personal, client, health or financial
        information, passwords, recovery phrases, private keys or other secrets.
      </p>
      <p>Masking does not make text anonymous, and using Maskline does not make you compliant with any law or professional rule.</p>

      <h2>4. AI answers</h2>
      <p>
        AI answers can be wrong, incomplete, out of date or biased. They are not legal, tax, accounting, financial, medical or other
        professional advice. Check anything important yourself.
      </p>

      <h2>5. Test payments and your wallet</h2>
      <ul>
        <li>Use only the QoreChain testnet (diana) and test QOR, which has no monetary value. Never send real funds to this demo.</li>
        <li>The page shows the price of each question. QoreChain also charges a network fee in test QOR.</li>
        <li>Blockchain transactions can't be reversed, and there are no refunds.</li>
        <li>
          If the AI fails after you pay, you may be able to try again without paying again. The payment works for 15 minutes and only for that
          same conversation. Keep the page open. An answer isn't guaranteed.
        </li>
        <li>You are responsible for your wallet and its keys. Maskline never asks for a private key or recovery phrase.</li>
      </ul>

      <h2>6. What a receipt shows</h2>
      <p>
        A receipt lets you check whether the recorded part of your transcript, up to your question, has changed. It doesn't cover the last
        answer in the transcript. It doesn't prove that an answer is right, that every personal detail was hidden, or that nothing else was
        sent. It is not a legal, tax or audit record.
      </p>
      <p>
        Payment receipts are hybrid-signed, using classical and post-quantum signatures. This doesn't make every part of Maskline
        post-quantum, and it isn't a promise of security.
      </p>

      <h2>7. Fair use</h2>
      <p>
        Don't use Maskline to break the law, harm others, share content you have no right to use, attack or overload the service, or get around
        its checks or limits.
      </p>

      <h2>8. Other services</h2>
      <p>
        Maskline depends on other services, such as QoreX, QoreChain, Vercel, OpenRouter and AI model providers. Their own terms apply, and
        Maskline doesn't control them.
      </p>

      <h2>9. The code</h2>
      <p>
        This hosted demo isn't offered commercially. Maskline's code is under the Apache License 2.0, which has its own terms. Nothing on this
        page limits the rights that licence gives you. Third-party code has its own licences.
      </p>

      <h2>10. No warranty and limits on liability</h2>
      <p>
        The demo is provided "as is" and "as available", without warranties of any kind, as far as the law allows. To the same extent, the
        developer is not liable for any loss or damage from using it or being unable to use it. Nothing here removes rights or liability that
        the law doesn't allow to be removed.
      </p>

      <h2>11. Privacy and changes</h2>
      <p>
        The <Out href="/privacy">privacy policy</Out> explains how the demo handles data. These terms may change. The date at the top shows the
        latest update.
      </p>

      <Contact />
    </LegalPage>
  );
}

export function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy">
      <p className="legal-note">
        <strong>Disclaimer:</strong> Maskline is a hackathon demo, not a commercial product. Masking can miss personal details, so use made-up
        data only.
      </p>

      <h2>In short</h2>
      <ul>
        <li>Text and files are masked in your browser. They are sent only when you choose to pay and send.</li>
        <li>The masked text then goes to Maskline's server and outside AI services. Any detail the masking missed goes too.</li>
        <li>Your payment is public on QoreChain and can't be deleted. Your chat text isn't put on the chain.</li>
        <li>Maskline has no accounts, chat database, analytics or ads, and its code doesn't set cookies.</li>
      </ul>

      <h2>1. What stays in your browser</h2>
      <p>
        Your original text and file, the list that links placeholders to real values, and any PDF password you enter are used only in your
        browser. Maskline doesn't send the original file, the list or the password to its server. If masking misses a detail in your text,
        file or file name, that detail can be sent as part of the masked text.
      </p>
      <p>Maskline doesn't save your chat in browser storage. Reloading or closing the page clears it from the page.</p>
      <p>
        If you download a transcript, it is saved on your device. It holds the masked messages, the AI's answers and the transaction IDs. It
        can also hold details the masking missed, so store and share it carefully. The Verify page reads it in your browser and doesn't upload
        it. It only looks up the transactions.
      </p>

      <h2>2. What is sent when you pay and send</h2>
      <p>
        After the payment, your browser sends Maskline's server the transaction ID and the whole masked conversation. This includes masked file
        text, masked file names and earlier AI answers. The server checks your messages for some known kinds of private data and refuses them
        if it finds any, but it can't catch everything. This check runs after the text reaches the server, and your browser runs the same
        check on each new message before payment.
      </p>
      <p>
        Maskline's server doesn't save your chat. To check the payment, it reads the public transaction, including your wallet address. Its
        own log entries can include message and character counts, the number of possible private details found, status and error codes, how
        the AI model was chosen, and which model answered. They don't include your chat text, wallet address or transaction ID.
      </p>

      <h2>3. AI services</h2>
      <p>
        If the checks pass, Maskline's server sends the masked conversation to <Out href="https://openrouter.ai/privacy">OpenRouter</Out>, which
        passes it to an AI model provider. If one model fails, others may be tried, so more than one provider may receive it. For chats without
        a file, up to the last three masked messages (at most 6,000 characters) also go through OpenRouter to TypeSafe's Jev model, which helps
        choose the AI model.
      </p>
      <p>
        These services follow their own data policies. Some, including providers of free models, may store what they receive or use it for
        training. They may process it in other countries. Maskline can't control or delete what they keep.
      </p>

      <h2>4. What is public on QoreChain</h2>
      <p>
        Each payment publicly shows your wallet address, Maskline's address, the amount, fee, time and signatures. It also includes a short
        note with a fingerprint (hash) of the masked conversation, the masking policy number, the message count and the number of hidden
        values.
      </p>
      <p>
        The chat text isn't on the chain, but anyone who has or correctly guesses the exact masked conversation can check it against the
        fingerprint. Other activity from the same wallet may be linked to you. Maskline can't change or delete blockchain records.
      </p>

      <h2>5. Hosting and network connections</h2>
      <ul>
        <li>
          <strong>Vercel</strong> hosts the site and can process visit details such as your IP address, browser and the time, under{" "}
          <Out href="https://vercel.com/legal/privacy-policy">its privacy policy</Out>. Payment checks made by your browser also pass through
          Vercel to QoreChain's test server.
        </li>
        <li>
          <strong>QoreChain's test server</strong> (evm-testnet.qore.host) is contacted directly by your browser when the chat page loads, to
          read the masking policy. It can see your IP address, even if you never connect a wallet.
        </li>
        <li>
          <strong>QoreX</strong> is a separate wallet. When you connect it, the page receives your public wallet address, never your private
          key. QoreX and the networks it contacts have their own data practices.
        </li>
        <li>
          <strong>Outside links</strong>, such as the QoreChain explorer, GitHub and other privacy policies, open other sites with their own
          data practices.
        </li>
      </ul>

      <h2>6. Cookies and browser storage</h2>
      <p>
        Maskline's code sets no cookies and has no analytics, ads or tracking. To load faster, the chat page keeps the masking model's files in
        a browser cache called <code>newmean-pii-models</code>. This cache holds no chat text. Your browser may also keep its usual copies of
        site files. You can remove both by clearing this site's data and your browser's cached files.
      </p>

      <h2>7. Why data is used</h2>
      <p>
        Data is used only to run the demo: to answer your question, check payments, keep the service working and find errors. The developer
        doesn't sell it or use it for ads. Other services may use data for their own purposes, as described above.
      </p>

      <h2>8. How long data is kept and your choices</h2>
      <p>
        Maskline keeps no chat database. Hosting logs are kept for as long as the hosting service's settings allow, other services follow
        their own rules, and blockchain records are permanent. Depending on where you live, you may have legal rights over your personal data,
        and nothing here limits them. Maskline has no accounts, so it may not be possible to link a log entry to you. For data other services
        hold, you may need to contact them directly.
      </p>
      <p>You can try the masking without a wallet or payment. To keep text from being sent, don't choose Pay and send.</p>

      <h2>9. Age</h2>
      <p>This demo is only for people aged 18 or over.</p>

      <h2>10. Changes</h2>
      <p>
        This policy may change as the demo changes. The date at the top shows the latest update. See also the{" "}
        <Out href="/terms">terms and conditions</Out>.
      </p>

      <Contact />
    </LegalPage>
  );
}

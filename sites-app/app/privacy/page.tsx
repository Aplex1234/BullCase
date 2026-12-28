import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy policy | BullCase",
  description: "What BullCase stores, what stays in your browser, and which outside services it contacts.",
};

export default function PrivacyPage() {
  return (
    <main className="wrap privacy">
      <Link className="wordmark" href="/">Bull<span>Case</span></Link>
      <article>
        <h1>Privacy policy</h1>
        <p>Effective December 28, 2026. BullCase is a personal side project operated by Alex Karamov, not a registered business.</p>

        <h2>No account</h2>
        <p>There is no sign-in. BullCase does not ask for your name or email, and it has no ads or analytics.</p>

        <h2>What stays in your browser</h2>
        <p>Your watchlist, up to five recent companies, valuation assumptions and theme are saved in this browser&rsquo;s local storage. So are AI provider keys, but only if you choose to remember them. Clear your site data to remove all of it.</p>

        <h2>What the server keeps</h2>
        <p>The BullCase server runs on your own computer when you use it locally. It keeps a cache of public company data, how often each company was opened, short-lived request counters, and basic error logs.</p>

        <h2>AI Research and provider keys</h2>
        <p>When you ask a question, BullCase sends it, the recent conversation, your key, and the company&rsquo;s financial evidence to the provider you picked: OpenRouter, Groq or Google AI Studio. Their terms apply to what they receive. BullCase does not save conversations.</p>

        <h2>Outside services</h2>
        <ul>
          <li>The SEC, Yahoo Finance, Nasdaq, Wikipedia, Google News and the Federal Reserve receive requests for the companies you look up.</li>
          <li>If you set an SEC contact email, it is stored in a file on the server and sent only to the SEC.</li>
          <li>Company logos load straight from image hosts, which can see your IP address.</li>
        </ul>

        <h2>Questions</h2>
        <p>Email <a href="mailto:GarretLipkin@gmail.com">GarretLipkin@gmail.com</a>. Never include an API key.</p>
      </article>
    </main>
  );
}

// /terms (B4, #127): open to anyone. DRAFT for Kamal to approve (a lawyer's read is his call).
import LegalShell from '../legal-shell';
import { CONTACT_EMAIL, LEGAL_UPDATED, OPERATOR } from '../../lib/legal.ts';

export const metadata = { title: 'Terms · Itinera' };

export default function TermsPage() {
  const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
  return (
    <LegalShell
      title="Terms of use"
      updated={LEGAL_UPDATED}
      lede={<>
        <p>{OPERATOR} is a free planner in beta. It finds and compares flights and hotels; it doesn&apos;t sell travel. You book with the seller you choose, on their site.</p>
        <p>Prices come from providers and can change. Check the final price before you pay.</p>
      </>}
    >
      <h2>The service</h2>
      <p>{OPERATOR} reads the trip you describe, searches flights and hotels through travel data providers, and shows you a few plans to compare. It is free and in an invite-only beta. By using it, you agree to these terms.</p>

      <h2>We don&apos;t sell travel</h2>
      <p>{OPERATOR} doesn&apos;t sell tickets or rooms, take bookings or payments, or earn a commission. Each booking link takes you to an airline, hotel or booking site. What you buy there is between you and that seller, under their terms, prices and policies, including changes, cancellations and refunds.</p>

      <h2>Prices and availability</h2>
      <p>Prices and availability come from our providers, with the time they were checked. They can change or sell out at any moment, and some may not include every tax or fee. Always confirm the final price, dates, times and conditions on the seller&apos;s site before you pay.</p>

      <h2>The AI can be wrong</h2>
      <p>{OPERATOR} uses AI to read your trip and to explain and compare options. It can misread, leave something out or get a detail wrong. Check what matters to you, such as visas, entry rules, baggage and connection times, with the airline, the hotel or an official source.</p>

      <h2>Fair use and limits</h2>
      <p>The beta has daily limits on searches and messages per person, and overall limits that can pause searching for everyone until the next day. Please use {OPERATOR} for your own trip planning: don&apos;t scrape it, automate it, resell it, try to get around its limits or sign-in, or use it to break the law. Your invite is for you; don&apos;t share your account.</p>

      <h2>Your content</h2>
      <p>What you type stays yours. You let us use it to run {OPERATOR} for you, as the <a href="/privacy">privacy policy</a> describes. You can delete it at any time from <a href="/data">Your data</a>.</p>

      <h2>No warranty</h2>
      <p>{OPERATOR} is a beta, offered as it is, without any warranty. We don&apos;t promise that it will be available, complete or error-free, or that a price or plan it shows is the best one. To the extent the law allows, we aren&apos;t liable for losses from using it, including bookings you make with sellers.</p>

      <h2>Changes and ending</h2>
      <p>We may change {OPERATOR} or these terms, or pause or end the beta, at any time. If we end it, we&apos;ll say so in {OPERATOR} first where we can. We may close an account that breaks these terms.</p>

      <h2>Contact</h2>
      <p>{mail}</p>
    </LegalShell>
  );
}

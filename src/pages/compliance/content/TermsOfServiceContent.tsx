import React from "react";
import { Section, link, list } from "./parts";

/**
 * The page body on its own, without the navigation and footer, so the build
 * can prerender it for crawlers (see src/prerender).
 */
const TermsOfServiceContent = () => (
  <>
    <div className="max-w-[65ch] text-[15px] sm:text-base leading-[1.7] text-white/75 space-y-9">
      <header className="space-y-2">
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] leading-tight text-white">Terms of Service</h1>
        <p className="text-sm text-white/40">Last updated: 28 November 2026</p>
      </header>

      <Section title="1. Acceptance of Terms">
        <p>By accessing or using SingSpree, you agree to be bound by these Terms of Service. If you do not agree, you may not use the service.</p>
      </Section>

      <Section title="2. Description of Service">
        <p>SingSpree is a free, browser-based karaoke platform that lets users sing along to songs with real-time pitch scoring. The service is provided as-is for personal, non-commercial use.</p>
      </Section>

      <Section title="3. User Conduct">
        <p>You agree not to:</p>
        <ul className={list}>
          <li>Use the service for any unlawful purpose</li>
          <li>Attempt to interfere with or disrupt the service</li>
          <li>Impersonate other users or misrepresent your identity</li>
          <li>Use automated tools to scrape or overload the service</li>
          <li>Post comments, voice comments or profile pictures that are unlawful, hateful, harassing or sexually explicit, that infringe someone else&apos;s rights, or that record people who haven&apos;t agreed to it</li>
        </ul>
        <p>Comments and voice comments are public. What you post stays yours, and you allow us to show and play it on SingSpree until you delete it. We may remove content that breaks these rules and close accounts that keep posting it. You can report a comment from the menu next to it, and a person or their picture with the flag on their profile. You can also block someone in both places, and you won&apos;t see their comments any more.</p>
      </Section>

      <Section title="4. Intellectual Property">
        <p>Song lyrics and musical compositions displayed on SingSpree are the property of their respective rights holders. SingSpree does not claim ownership of any third-party content. The SingSpree software and design are the property of the operator.</p>
        <p>Recordings of your singing are yours to listen to and delete on your profile. A share video made by SingSpree contains a short part of a song&apos;s backing track and is for sharing from your personal accounts, not for commercial use.</p>
      </Section>

      <Section title="5. Third-Party Services">
        <p>
          SingSpree uses embedded YouTube videos. By using SingSpree, you also agree to the{" "}
          <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer" className={link}>
            YouTube Terms of Service
          </a>{" "}
          and{" "}
          <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className={link}>
            Google Privacy Policy
          </a>.
        </p>
      </Section>

      <Section title="6. Disclaimer of Warranties">
        <p>The service is provided "as is" and "as available" without warranties of any kind, either express or implied. We do not guarantee that the service will be uninterrupted, error-free, or free of harmful components.</p>
      </Section>

      <Section title="7. Limitation of Liability">
        <p>To the fullest extent permitted by law, the operator shall not be liable for any indirect, incidental, special, or consequential damages arising from your use of or inability to use the service.</p>
      </Section>

      <Section title="8. Modifications">
        <p>We reserve the right to modify these terms at any time. Changes take effect when posted on this page. Continued use of the service after changes constitutes acceptance of the revised terms.</p>
      </Section>

      <Section title="9. Governing Law">
        <p>These terms are governed by the laws of the Federal Republic of Germany. Any disputes shall be subject to the jurisdiction of the courts in Germany.</p>
      </Section>

      <Section title="10. Contact">
        <p>
          Questions about these terms? See our{" "}
          <a href="/contact" className={link}>Contact page</a>.
        </p>
      </Section>
    </div>
  </>
);

export default TermsOfServiceContent;

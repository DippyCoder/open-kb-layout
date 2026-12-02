import { useEffect } from "react";
import { Link } from "react-router-dom";
import { REPO_URL } from "../lib/api";

const UPDATED = "December 2, 2026";

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="legal-table">
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const ext = (href: string, label: string) => (
  <a href={href} target="_blank" rel="noreferrer">
    {label}
  </a>
);

export function Privacy() {
  useEffect(() => {
    const prev = document.title;
    document.title = "Privacy Policy - Open KB Layout";
    return () => {
      document.title = prev;
    };
  }, []);

  return (
    <article className="wrap page-pad legal">
      <header className="legal-head">
        <p className="eyebrow">Last updated {UPDATED}</p>
        <h1 className="h1">Privacy Policy</h1>
        <p className="lead">
          Open KB Layout collects only what it needs to let you sign in with GitHub and save, share and favorite
          keyboard layouts. It does not sell your data, show ads or use tracking analytics.
        </p>
      </header>

      <section>
        <p>
          This policy covers the Open KB Layout website and its API ("the Service"), operated by DippyCoder ("we",
          "us"). It explains what we collect, why, who else handles it, and what you can do about it. By using the
          Service you agree to this policy.
        </p>
      </section>

      <section>
        <h2>Information we collect</h2>
        <p>You can browse and edit layouts without an account. Signing in stores the items below.</p>
        <Table
          head={["What", "Source", "Details"]}
          rows={[
            [
              "GitHub profile",
              "GitHub, when you sign in",
              <>
                Numeric user ID, username, display name and avatar URL. We request only the <code>read:user</code>{" "}
                scope, never your email, repositories or private data.
              </>,
            ],
            [
              "Layouts",
              "You",
              "Title, description (up to 500 characters), key data, public or private setting, created and updated times, and remix credit (original layout, title and author).",
            ],
            ["Favorites", "You", "Which public layouts you favorited and when."],
            ["Session", "Us", "A random session token, stored server-side with your profile for up to 30 days."],
            ["Moderation records", "Admins", "If an account is banned, its username, user ID and the ban record."],
          ]}
        />
        <p>
          <strong>Stored in your browser only.</strong> Your theme choice and unsaved editor drafts are kept in your
          browser's local storage. They never leave your device unless you save the layout.
        </p>
        <p>
          <strong>Cookies.</strong> We use two strictly necessary cookies, both HttpOnly and SameSite=Lax:
        </p>
        <ul>
          <li>
            <code>okl_session</code> keeps you signed in and expires after 30 days or when you sign out.
          </li>
          <li>
            <code>okl_state</code> protects the GitHub sign-in against forgery and expires after 10 minutes.
          </li>
        </ul>
        <p>We use no advertising, analytics or tracking cookies.</p>
        <p>
          <strong>Technical data.</strong> Like any website, our hosting provider (Cloudflare) processes your IP address, browser
          user agent and request details to deliver pages and block abuse. We do not store these in our own
          databases.
        </p>
      </section>

      <section>
        <h2>How we use information</h2>
        <p>We use your data only to run the Service:</p>
        <ul>
          <li>Sign you in and keep you signed in.</li>
          <li>Save your layouts and favorites to your account.</li>
          <li>Show public layouts on Discover, search and your profile page, with your username and avatar as the author.</li>
          <li>Credit the original author when someone remixes a public layout.</li>
          <li>Count favorites to sort layouts by popularity.</li>
          <li>Moderate content, including featuring layouts, removing layouts and banning accounts that break the rules.</li>
        </ul>
        <p>
          <strong>What is public.</strong> Layouts you mark public, your username, avatar and the number of favorites a
          layout has are visible to anyone. Private layouts are visible only to you, and to admins when needed for
          moderation. Who favorited a layout is never shown.
        </p>
        <p>We do not sell your data, use it for advertising, or use it to train AI models.</p>
      </section>

      <section>
        <h2>Sharing and third-party services</h2>
        <p>We share data only with the services that run the site, and only what each needs.</p>
        <Table
          head={["Service", "Why", "Data it handles"]}
          rows={[
            [
              ext("https://www.cloudflare.com/privacypolicy/", "Cloudflare"),
              "Hosting, storage and security",
              "All account data, layouts, favorites and sessions; IP addresses and request logs",
            ],
            [
              ext("https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement", "GitHub"),
              "Sign-in",
              "Your sign-in request; GitHub returns your public profile to us",
            ],
            [
              ext("https://policies.google.com/privacy", "Google Fonts"),
              "Loading the site's typefaces",
              "Your IP address and browser details when fonts load",
            ],
          ]}
        />
        <p>
          We may also disclose data if the law requires it, or to protect the Service and its users from abuse.
          Cloudflare may process data outside your country, including in the United States.
        </p>
      </section>

      <section>
        <h2>Data retention and security</h2>
        <p>We keep your data while your account exists, and delete it when you ask.</p>
        <ul>
          <li>
            <strong>Sessions</strong> expire after 30 days, or immediately when you sign out.
          </li>
          <li>
            <strong>Layouts</strong> stay until you delete them. Deleting a layout also removes it from Discover and
            clears its favorites.
          </li>
          <li>
            <strong>Profile data</strong> stays while you have saved layouts or favorites, and is refreshed from GitHub
            each time you sign in.
          </li>
          <li>
            <strong>Moderation records</strong> are kept while a ban is active.
          </li>
          <li>
            <strong>Remix credit</strong> on other people's layouts keeps your username and the original title, even
            after you delete the original.
          </li>
        </ul>
        <p>
          All traffic uses HTTPS. Session cookies are HttpOnly so page scripts cannot read them. We never receive your
          GitHub password, and we do not keep your GitHub access token after sign-in. No system is perfectly secure,
          so we cannot guarantee absolute security.
        </p>
      </section>

      <section>
        <h2>Your rights and choices</h2>
        <p>You can see, change and delete your data at any time.</p>
        <ul>
          <li>
            <strong>Access and edit:</strong> your layouts and favorites are all visible in{" "}
            <Link to="/me">My layouts</Link>, and you can edit or delete each one.
          </li>
          <li>
            <strong>Delete your account:</strong> to remove your profile, layouts and favorites entirely, contact us
            as described below and we will do it within 30 days.
          </li>
          <li>
            <strong>Revoke access:</strong> you can revoke Open KB Layout's access in GitHub under Settings,
            Applications, Authorized OAuth Apps.
          </li>
          <li>
            <strong>Export:</strong> you can export any layout as JSON, KLE JSON, PNG or SVG.
          </li>
        </ul>
        <p>
          If you are in the EU, UK or California, you also have the right to object to processing, request a copy of
          your data, and complain to your local data protection authority. Our legal basis for processing is providing
          the service you asked for (contract) and keeping it safe (legitimate interest).
        </p>
      </section>

      <section>
        <h2>Children</h2>
        <p>
          The Service is not directed at children under 13, matching GitHub's own minimum age. We do not knowingly
          collect data from them.
        </p>
      </section>

      <section>
        <h2>Changes to this policy</h2>
        <p>
          We will update the date at the top of this page when the policy changes. Significant changes will be
          announced on the site.
        </p>
      </section>

      <section>
        <h2>Contact</h2>
        <p>
          For questions or deletion requests, open an issue on {ext(`${REPO_URL}/issues`, "GitHub")}.
        </p>
      </section>
    </article>
  );
}

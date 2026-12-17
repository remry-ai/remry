// Which tool a link points at: for the Links lists (the icon is the tool's logo, bundled in
// $lib/link/source-icons.ts, or else a letter mark; nothing is fetched), and for Sync now,
// which reads a private page only through a connector for its tool. Pure.

export interface LinkSource {
  /** The tool's name, for the tooltip: "Linear". */
  readonly name: string;
  /** One or two letters drawn in the icon: "L". */
  readonly mark: string;
  /**
   * Matches the name of an MCP server or connector that reads it ("Notion", "claude.ai Google Drive").
   * Left out for a public site (YouTube), which is read as it is, so Sync now never asks for one.
   */
  readonly connector?: RegExp;
}

interface SourceRule {
  readonly host: RegExp;
  readonly path?: RegExp;
  readonly source: LinkSource;
}

// First match wins, so the path-specific rules for a host come before its catch-all.
const RULES: readonly SourceRule[] = [
  { host: /(^|\.)linear\.app$/, source: { name: 'Linear', mark: 'L', connector: /linear/i } },
  { host: /(^|\.)notion\.(so|site)$/, source: { name: 'Notion', mark: 'N', connector: /notion/i } },
  { host: /(^|\.)github\.com$/, source: { name: 'GitHub', mark: 'GH', connector: /github/i } },
  { host: /(^|\.)gitlab\.com$/, source: { name: 'GitLab', mark: 'GL', connector: /gitlab/i } },
  { host: /(^|\.)bitbucket\.org$/, source: { name: 'Bitbucket', mark: 'B', connector: /bitbucket|atlassian/i } },
  { host: /\.atlassian\.net$/, path: /^\/wiki(\/|$)/, source: { name: 'Confluence', mark: 'C', connector: /atlassian|confluence/i } },
  { host: /\.atlassian\.net$/, source: { name: 'Jira', mark: 'J', connector: /atlassian|jira/i } },
  { host: /^docs\.google\.com$/, path: /^\/spreadsheets\//, source: { name: 'Google Sheets', mark: 'S', connector: /google|drive|sheets/i } },
  { host: /^docs\.google\.com$/, path: /^\/presentation\//, source: { name: 'Google Slides', mark: 'S', connector: /google|drive|slides/i } },
  { host: /^docs\.google\.com$/, path: /^\/forms\//, source: { name: 'Google Forms', mark: 'F', connector: /google|drive|forms/i } },
  { host: /^docs\.google\.com$/, source: { name: 'Google Docs', mark: 'D', connector: /google|drive|docs/i } },
  { host: /^drive\.google\.com$/, source: { name: 'Google Drive', mark: 'D', connector: /google|drive/i } },
  { host: /^mail\.google\.com$/, source: { name: 'Gmail', mark: 'M', connector: /gmail|google/i } },
  { host: /^calendar\.google\.com$/, source: { name: 'Google Calendar', mark: 'C', connector: /calendar|google/i } },
  { host: /^meet\.google\.com$/, source: { name: 'Google Meet', mark: 'M', connector: /meet|google/i } },
  { host: /(^|\.)figma\.com$/, source: { name: 'Figma', mark: 'F', connector: /figma/i } },
  { host: /(^|\.)miro\.com$/, source: { name: 'Miro', mark: 'M', connector: /miro/i } },
  { host: /(^|\.)(lucid\.app|lucidchart\.com)$/, source: { name: 'Lucid', mark: 'L', connector: /lucid/i } },
  { host: /(^|\.)slack\.com$/, source: { name: 'Slack', mark: 'S', connector: /slack/i } },
  { host: /(^|\.)discord\.(com|gg)$/, source: { name: 'Discord', mark: 'D', connector: /discord/i } },
  { host: /(^|\.)zoom\.(us|com)$/, source: { name: 'Zoom', mark: 'Z', connector: /zoom/i } },
  { host: /(^|\.)loom\.com$/, source: { name: 'Loom', mark: 'L', connector: /loom/i } },
  { host: /(^|\.)asana\.com$/, source: { name: 'Asana', mark: 'A', connector: /asana/i } },
  { host: /(^|\.)trello\.com$/, source: { name: 'Trello', mark: 'T', connector: /trello/i } },
  { host: /(^|\.)clickup\.com$/, source: { name: 'ClickUp', mark: 'CU', connector: /clickup/i } },
  { host: /(^|\.)airtable\.com$/, source: { name: 'Airtable', mark: 'A', connector: /airtable/i } },
  { host: /(^|\.)coda\.io$/, source: { name: 'Coda', mark: 'C', connector: /coda/i } },
  { host: /(^|\.)dropbox\.com$/, source: { name: 'Dropbox', mark: 'D', connector: /dropbox/i } },
  { host: /(^|\.)box\.com$/, source: { name: 'Box', mark: 'B', connector: /\bbox\b/i } },
  { host: /(^|\.)hubspot\.com$/, source: { name: 'HubSpot', mark: 'H', connector: /hubspot/i } },
  { host: /(^|\.)zendesk\.com$/, source: { name: 'Zendesk', mark: 'Z', connector: /zendesk/i } },
  { host: /(^|\.)intercom\.(com|io)$/, source: { name: 'Intercom', mark: 'I', connector: /intercom/i } },
  { host: /(^|\.)sentry\.io$/, source: { name: 'Sentry', mark: 'S', connector: /sentry/i } },
  { host: /(^|\.)datadoghq\.(com|eu)$/, source: { name: 'Datadog', mark: 'DD', connector: /datadog/i } },
  { host: /(^|\.)pagerduty\.com$/, source: { name: 'PagerDuty', mark: 'PD', connector: /pagerduty/i } },
  { host: /(^|\.)(youtube\.com|youtu\.be)$/, source: { name: 'YouTube', mark: 'Y' } }
];

/** Every tool `linkSource` knows, once each, in the order it matches them. */
export const LINK_SOURCES: readonly LinkSource[] = [...new Set(RULES.map((r) => r.source))];

const parse = (url: string): URL | null => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};

/** The known tool a URL belongs to, or null for any other address. */
export const linkSource = (url: string): LinkSource | null => {
  const parsed = parse(url);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const rule = RULES.find((r) => r.host.test(host) && (!r.path || r.path.test(parsed.pathname)));
  return rule?.source ?? null;
};

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * What to show for a link: its title, or else its host and path. With a source,
 * a leading "Linear:" (the tool's name) is dropped, since the icon shows it.
 */
export const linkLabel = (title: string | null, url: string, source: LinkSource | null = null): string => {
  const trimmed = title?.trim();
  if (trimmed) {
    if (!source) return trimmed;
    const stripped = trimmed.replace(new RegExp(`^${escapeRegExp(source.name)}\\s*[:\\-–—]\\s*`, 'i'), '');
    return stripped || trimmed;
  }
  const parsed = parse(url);
  if (!parsed) return url;
  const path = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.hostname.replace(/^www\./, '')}${path}`;
};


/**
 * The tool a link belongs to when none of `servers` (the assistant's connected MCP servers)
 * can read it, so a private page there can only be fetched as a public one; null when one can,
 * or when it isn't a known tool or is a public site with no connector (fetched as it is).
 */
export const missingConnector = (url: string, servers: readonly string[]): LinkSource | null => {
  const source = linkSource(url);
  const connector = source?.connector;
  if (!source || !connector) return null;
  return servers.some((name) => connector.test(name)) ? null : source;
};

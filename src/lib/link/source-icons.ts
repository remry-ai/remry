// The logos `SourceIcon` draws for the tools `linkSource` knows: Simple Icons (CC0) for most, and
// for the brands it no longer carries (Slack, the Microsoft apps, Salesforce, LinkedIn) paths
// copied from Material Design Icons (`mdi-source-icons.ts`). All bundled: nothing is fetched.
// Each is one SVG path on a 24×24 grid, drawn in the text colour, not the brand's. A tool
// missing here keeps its letter mark: Zoom and Box, whose logos are wordmarks, unreadable at
// 14px, and any tool added to `linkSource` without one. Keyed by `LinkSource.name`;
// a unit test checks every key names a known tool.
//
// Named imports only, so the build keeps just these icons. `simple-icons` is pinned to an exact
// version: a major release removes icons, so update it on purpose and run the tests.

import {
  siAirtable, siAsana, siBitbucket, siClickup, siCoda, siConfluence, siDatadog, siDiscord,
  siDropbox, siFigma, siGithub, siGitlab, siGmail, siGooglecalendar, siGoogledocs, siGoogledrive,
  siGoogleforms, siGooglemeet, siGooglesheets, siGoogleslides, siHubspot, siIntercom, siJira,
  siLinear, siLoom, siLucid, siMiro, siNotion, siPagerduty, siSentry, siTrello, siYoutube,
  siZendesk
} from 'simple-icons';
import { MDI_SOURCE_ICON_PATHS } from '$lib/link/mdi-source-icons';

export const SOURCE_ICON_PATHS: Readonly<Record<string, string>> = {
  Linear: siLinear.path,
  Notion: siNotion.path,
  GitHub: siGithub.path,
  GitLab: siGitlab.path,
  Bitbucket: siBitbucket.path,
  Confluence: siConfluence.path,
  Jira: siJira.path,
  'Google Sheets': siGooglesheets.path,
  'Google Slides': siGoogleslides.path,
  'Google Forms': siGoogleforms.path,
  'Google Docs': siGoogledocs.path,
  'Google Drive': siGoogledrive.path,
  Gmail: siGmail.path,
  'Google Calendar': siGooglecalendar.path,
  'Google Meet': siGooglemeet.path,
  Figma: siFigma.path,
  Miro: siMiro.path,
  Lucid: siLucid.path,
  Discord: siDiscord.path,
  Loom: siLoom.path,
  Asana: siAsana.path,
  Trello: siTrello.path,
  ClickUp: siClickup.path,
  Airtable: siAirtable.path,
  Coda: siCoda.path,
  Dropbox: siDropbox.path,
  HubSpot: siHubspot.path,
  Zendesk: siZendesk.path,
  Intercom: siIntercom.path,
  Sentry: siSentry.path,
  Datadog: siDatadog.path,
  PagerDuty: siPagerduty.path,
  YouTube: siYoutube.path,
  ...MDI_SOURCE_ICON_PATHS
};

/** The logo's SVG path for a tool, or null to draw its letter mark. */
export const sourceIconPath = (name: string): string | null => SOURCE_ICON_PATHS[name] ?? null;

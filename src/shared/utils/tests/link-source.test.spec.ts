import { describe, it, expect } from 'vitest';
import { LINK_SOURCES, linkLabel, linkSource, missingConnector } from '../link-source';

describe('linkSource', () => {
  it('recognises the tools people import from', () => {
    expect(linkSource('https://linear.app/acme/issue/ENG-123/fix')?.name).toBe('Linear');
    expect(linkSource('https://www.notion.so/acme/Roadmap-abc')?.name).toBe('Notion');
    expect(linkSource('https://acme.notion.site/Roadmap-abc')?.name).toBe('Notion');
    expect(linkSource('https://github.com/acme/api/pull/4')?.mark).toBe('GH');
  });

  it('tells hosts that serve several tools apart by path', () => {
    expect(linkSource('https://acme.atlassian.net/browse/ENG-1')?.name).toBe('Jira');
    expect(linkSource('https://acme.atlassian.net/wiki/spaces/ENG')?.name).toBe('Confluence');
    expect(linkSource('https://docs.google.com/spreadsheets/d/x')?.name).toBe('Google Sheets');
    expect(linkSource('https://docs.google.com/document/d/x')?.name).toBe('Google Docs');
  });

  it('recognises the other common tools', () => {
    expect(linkSource('https://acme.zoom.us/j/123')?.name).toBe('Zoom');
    expect(linkSource('https://www.loom.com/share/abc')?.name).toBe('Loom');
    expect(linkSource('https://miro.com/app/board/x')?.name).toBe('Miro');
    expect(linkSource('https://app.box.com/s/x')?.name).toBe('Box');
    expect(linkSource('https://bitbucket.org/acme/api')?.name).toBe('Bitbucket');
    expect(linkSource('https://acme.zendesk.com/agent/tickets/1')?.name).toBe('Zendesk');
    expect(linkSource('https://mail.google.com/mail/u/0/#inbox/x')?.name).toBe('Gmail');
    expect(linkSource('https://docs.google.com/forms/d/x')?.name).toBe('Google Forms');
    expect(linkSource('https://youtu.be/abc')?.name).toBe('YouTube');
  });

  it('recognises the Microsoft apps, and a SharePoint file by its kind', () => {
    expect(linkSource('https://teams.microsoft.com/l/channel/x')?.name).toBe('Microsoft Teams');
    expect(linkSource('https://outlook.office.com/mail/inbox')?.name).toBe('Outlook');
    expect(linkSource('https://acme.sharepoint.com/:w:/r/sites/eng/Plan.docx')?.name).toBe('Word');
    expect(linkSource('https://acme.sharepoint.com/:x:/r/sites/eng/Budget')?.name).toBe('Excel');
    expect(linkSource('https://acme.sharepoint.com/sites/eng/Shared%20Documents/Deck.pptx')?.name).toBe('PowerPoint');
    expect(linkSource('https://acme-my.sharepoint.com/personal/sam/Documents')?.name).toBe('OneDrive');
    expect(linkSource('https://acme.sharepoint.com/sites/eng')?.name).toBe('SharePoint');
    expect(linkSource('https://1drv.ms/f/s!abc')?.name).toBe('OneDrive');
    expect(linkSource('https://www.office.com/launch/word')?.name).toBe('Microsoft 365');
    expect(linkSource('https://acme.lightning.force.com/lightning/r/Account/1')?.name).toBe('Salesforce');
    expect(linkSource('https://www.linkedin.com/in/sam')?.name).toBe('LinkedIn');
  });

  it('names each tool once', () => {
    const names = LINK_SOURCES.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('returns null for other addresses, and for text that is not a URL', () => {
    expect(linkSource('https://example.com/linear.app')).toBeNull();
    expect(linkSource('https://notlinear.app/x')).toBeNull();
    expect(linkSource('not a url')).toBeNull();
  });
});

describe('linkLabel', () => {
  it('prefers the title, then the host and path', () => {
    expect(linkLabel('Linear: ENG-123', 'https://linear.app/x')).toBe('Linear: ENG-123');
    expect(linkLabel(null, 'https://www.example.com/a/b/')).toBe('example.com/a/b');
    expect(linkLabel('  ', 'https://example.com/')).toBe('example.com');
  });

  it("drops the tool's name from the title when the icon shows it", () => {
    const linear = linkSource('https://linear.app/x');
    expect(linkLabel('Linear: ENG-123', 'https://linear.app/x', linear)).toBe('ENG-123');
    expect(linkLabel('linear - ENG-123', 'https://linear.app/x', linear)).toBe('ENG-123');
    expect(linkLabel('Linear', 'https://linear.app/x', linear)).toBe('Linear');
    expect(linkLabel('Linear roadmap', 'https://linear.app/x', linear)).toBe('Linear roadmap');
  });
});


describe('missingConnector', () => {
  it('names a tool no connected server reads', () => {
    expect(missingConnector('https://linear.app/x', ['Notion'])?.name).toBe('Linear');
    expect(missingConnector('https://linear.app/x', ['claude.ai Linear'])).toBeNull();
  });

  it('asks for nothing for a public site or an unknown address', () => {
    expect(missingConnector('https://www.youtube.com/watch?v=x', [])).toBeNull();
    expect(missingConnector('https://example.com/x', [])).toBeNull();
  });
});

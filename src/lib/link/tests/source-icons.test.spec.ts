import { describe, it, expect } from 'vitest';
import { LINK_SOURCES } from '$shared/utils/link-source';
import { SOURCE_ICON_PATHS, sourceIconPath } from '../source-icons';

describe('source icons', () => {
  it('names only tools linkSource knows', () => {
    const known = new Set(LINK_SOURCES.map((s) => s.name));
    expect(Object.keys(SOURCE_ICON_PATHS).filter((name) => !known.has(name))).toEqual([]);
  });

  it('has a path for each logo', () => {
    for (const path of Object.values(SOURCE_ICON_PATHS)) expect(path).toMatch(/^[Mm]/);
  });

  it('leaves a tool without a logo to its letter mark', () => {
    expect(sourceIconPath('Zoom')).toBeNull();
    expect(sourceIconPath('Box')).toBeNull();
  });

  it('draws Slack and the Microsoft apps from Material Design Icons', () => {
    for (const name of ['Slack', 'Microsoft Teams', 'Word', 'Excel', 'PowerPoint', 'Outlook', 'SharePoint', 'OneDrive']) {
      expect(sourceIconPath(name)).not.toBeNull();
    }
  });
});

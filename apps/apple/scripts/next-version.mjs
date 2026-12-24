import { above } from '../../../tools/store-list.mjs';

/** Every state Apple has for a version (AppVersionState). In the first group it is still being made or looked at, and more
    builds with its number are welcome. In the second it has been approved, and Apple takes no more. */
export const OPEN = ['PREPARE_FOR_SUBMISSION', 'READY_FOR_REVIEW', 'WAITING_FOR_REVIEW', 'IN_REVIEW', 'REJECTED', 'METADATA_REJECTED', 'DEVELOPER_REJECTED', 'INVALID_BINARY', 'WAITING_FOR_EXPORT_COMPLIANCE'];
export const APPROVED = ['ACCEPTED', 'PENDING_DEVELOPER_RELEASE', 'PENDING_APPLE_RELEASE', 'PROCESSING_FOR_DISTRIBUTION', 'READY_FOR_DISTRIBUTION', 'REPLACED_WITH_NEW_VERSION'];
export const isVersion = text => /^\d{1,5}(\.\d{1,5}){0,2}$/.test(text);

/** The version that the next build gets, on the iPhone and the Mac alike: the highest one Apple has, or the one after it
    once that is approved on either. `versions` are Apple's, { version, state }, and `project` is MARKETING_VERSION in
    project.yml, which wins when somebody has raised it. */
export function nextVersion(versions, project) {
  for (const v of versions) if (!isVersion(v.version) || ![...OPEN, ...APPROVED].includes(v.state)) throw new Error(`Apple has a version "${v.version}" that is ${v.state}, which nobody here knows. Look at it in App Store Connect first.`);
  const highest = versions.reduce((top, v) => !top || above(v.version, top) ? v.version : top, null);
  if (!highest || above(project, highest)) return project;
  const [major, minor = 0, last = 0] = highest.split('.').map(Number);
  return versions.some(v => !above(highest, v.version) && APPROVED.includes(v.state)) ? `${major}.${minor}.${last + 1}` : highest;
}

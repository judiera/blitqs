import info from './buildInfo.json';

/**
 * Name, version and build number of this app, written to src/buildInfo.json by
 * packaging/build-info.js before each start / build (see the "pre*" scripts in package.json).
 */
const appBuild = {
  name: info.name || 'BlitQS',
  version: info.version || '0.0.0',
  build: info.build || 0,
  commit: info.commit || '',
  date: info.date || '',
  label: info.label || `${info.name || 'BlitQS'} ${info.version || ''}`,
};

export const shortLabel = `${appBuild.version} · build ${appBuild.build}`;
export default appBuild;

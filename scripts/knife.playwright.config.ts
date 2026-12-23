import base from '../playwright.config';
// The gameplay fixture starts and owns its own server on port 3193.
export default { ...base, testDir: '../tests/browser', webServer: undefined };

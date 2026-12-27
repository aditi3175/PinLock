// Build-time switches. Set NEXT_PUBLIC_SHOW_FINDINGS=true to show the curated
// mainnet findings that name issuers (home cards, recorded asset A/USDY scans,
// issuer examples on the pins page). Default off: the site then shows the scan
// tool (live only), the testnet demo, and the testnet vault-demo as the pins example.
export const SHOW_FINDINGS = process.env.NEXT_PUBLIC_SHOW_FINDINGS === 'true';

// The permanent testnet vault-demo from proofs/testnet.json (`persistent`).
export const TESTNET_VAULT = 'CBU5QYJLMV6IBL4UV7UNWX5VS2JIY25XYODGW57ZDVLABRCBN2YPBY5V';

// The permanent deep-dependency vault-demo (`persistent_deep`): vault -> immutable
// relay oracle -> upgradeable source, with the source upgraded after pinning.
export const TESTNET_DEEP_VAULT = 'CALCXELELS46QW7LATCZJAZSTWKDHOXFYYGHY7VSHXKPWNS6YAX42PP5';

// The re-point vault-demo (`repoint`): vault -> relay with an admin-only
// set_source -> source, re-pointed from source A to source B after the baseline.
export const TESTNET_REPOINT_VAULT = 'CCGPR6W7OF2ISJCXX4OFA4APWI2DCWFUTJVSAEH634C4QP5ILJP5PAOL';

// GitHub links (nav, mobile menu, footer, "View the code", Source links, evidence files on /proof and /docs).
// The repo is private until it goes public (Dec 28); flip this one line to true then. While false, a build
// has no links to the repo.
export const SHOW_GITHUB = false;
export const REPO = 'https://github.com/aditi3175/PinLock';
/** The released tag, for the Source links on /docs and /proof. */
export const REPO_TAG = 'v0.1.0';

/** The demo video (YouTube, unlisted), linked from the home hero and the footer. */
export const DEMO_VIDEO = 'https://www.youtube.com/watch?v=xeygyQBowyY';

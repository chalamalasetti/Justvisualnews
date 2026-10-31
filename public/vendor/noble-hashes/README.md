Argon2id for the private lock (vault-crypto.js), from @noble/hashes 2.0.1
(https://github.com/paulmillr/noble-hashes, MIT, independently audited).
Files copied unchanged from the npm package except for removed sourcemap
comments: argon2.js, blake2.js, _blake.js, _md.js, _u64.js, utils.js.
test/vault.test.mjs checks this copy against the RFC 9106 Argon2id test vector.
To update: npm pack @noble/hashes@<version>, copy the same files, rerun npm test.

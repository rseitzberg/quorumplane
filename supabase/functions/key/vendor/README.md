# Vendored: @simplewebauthn/server 14.2.1 (MIT)
The WebAuthn checks (registration and sign-in signatures, origin, relying party id, PIN flag, counter) are done by SimpleWebAuthn, a maintained, widely used library (https://github.com/MasterKale/SimpleWebAuthn). It is bundled here, pinned, so the function neither fetches code at start-up nor at deploy time (the local test stack and many hosts cannot reach jsr.io or npm from inside the function).

Rebuild (identical output for the same version):
```
npm init -y && npm i @simplewebauthn/server@14.2.1 esbuild
echo 'export { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from "@simplewebauthn/server";' > entry.js
npx esbuild entry.js --bundle --format=esm --platform=neutral --main-fields=module,main --conditions=import,module --minify --legal-comments=none --outfile=simplewebauthn-server-14.2.1.js
```
Bundled dependencies (all permissive licences): @hexagon/base64, @levischuck/tiny-cbor, @peculiar/asn1-*, @peculiar/x509, asn1js, pvtsutils, pvutils, tslib, reflect-metadata. Check the licences again when upgrading. Upgrade by changing the version above and rebuilding; the tests in scripts/test-key-check.mjs must still pass.

/** 內建安全規則的英文標題／說明／建議（掃描器產生的文字是繁中；非中文語系的介面用這份）。
 *  動態的 exposure.* 與 vuln.*（使用者規則）不在這裡。 */
export interface FindingText { title: string; detail: string; recommendation: string }
export const FINDING_TEXT: Readonly<Record<string, FindingText>> = {
  'content.sri.missing': {
    title: 'Cross-origin scripts lack Subresource Integrity',
    detail: 'Some <script> elements loaded from other origins have no integrity attribute. If the third-party host or CDN is compromised, tampered code runs directly in your page.',
    recommendation: 'Add an integrity attribute (SHA-384) and crossorigin="anonymous" to pinned third-party scripts. For scripts that change over time (such as analytics), restrict their sources with a CSP instead.',
  },
  'cookies.attributes': {
    title: 'Session cookie is missing security attributes',
    detail: 'A session cookie is missing one or more of the Secure, HttpOnly and SameSite attributes.',
    recommendation: 'Set Secure, HttpOnly and SameSite=Lax (or stricter) on session cookies.',
  },
  'cookies.samesite_none_without_secure': {
    title: 'Session cookie uses SameSite=None without Secure',
    detail: 'A cookie with SameSite=None and no Secure attribute may be rejected by browsers, or may be sent in cross-site contexts.',
    recommendation: 'Add the Secure attribute. If cross-site delivery is not needed, use SameSite=Lax instead.',
  },
  'dns.dmarc.missing': {
    title: 'No DMARC record found',
    detail: 'The domain has MX records but the _dmarc subdomain has no v=DMARC1 TXT record, so receivers cannot apply a policy to spoofed mail.',
    recommendation: 'Publish SPF and DKIM first, then roll out DMARC gradually, starting with p=none.',
  },
  'dns.mta_sts.missing': {
    title: 'No MTA-STS policy',
    detail: 'The _mta-sts subdomain has no v=STSv1 TXT record, so mail sent to this domain can be downgraded to an unencrypted or unauthenticated connection.',
    recommendation: 'Publish an _mta-sts TXT record and serve the policy at https://mta-sts.<domain>/.well-known/mta-sts.txt (start with mode: testing).',
  },
  'dns.tls_rpt.missing': {
    title: 'No TLS-RPT record',
    detail: 'The _smtp._tls subdomain has no v=TLSRPTv1 TXT record, so other mail servers cannot report TLS delivery failures to you.',
    recommendation: 'Publish an _smtp._tls TXT record (for example v=TLSRPTv1; rua=mailto:tls-reports@<domain>) alongside MTA-STS.',
  },
  'dns.caa.missing': {
    title: 'No CAA record',
    detail: 'Neither the host nor its parent domains publish a CAA record, so any public certificate authority may issue certificates for it.',
    recommendation: 'Publish CAA records that allow only the CAs you use (for example 0 issue "letsencrypt.org"), optionally with iodef for violation reports.',
  },
  'dns.spf.multiple': {
    title: 'Multiple SPF records',
    detail: 'The domain publishes more than one v=spf1 record. RFC 7208 treats this as a permanent error, so receivers act as if there were no SPF.',
    recommendation: 'Merge them into a single SPF record.',
  },
  'dns.spf.permissive': {
    title: 'SPF does not reject unauthorised senders',
    detail: 'The SPF record ends with +all or ?all, or has no all mechanism, so servers that are not listed still pass or get a neutral result.',
    recommendation: 'End the record with ~all (soft fail) or -all (fail), and pair it with DMARC.',
  },
  'dns.dmarc.monitor_only': {
    title: 'DMARC is monitor-only (p=none)',
    detail: 'The DMARC policy is p=none (or missing), so spoofed mail is neither quarantined nor rejected.',
    recommendation: 'Once the reports show your legitimate senders pass, move to p=quarantine and then p=reject.',
  },
  'dns.spf.missing': {
    title: 'No SPF record found',
    detail: 'The domain has MX records but no v=spf1 TXT record, which makes it easier to spoof as a mail sender.',
    recommendation: 'Publish an SPF record for the sending domain to reduce the risk of email spoofing.',
  },
  'fingerprint.jquery.outdated': {
    title: 'Outdated jQuery version with known XSS flaws',
    detail: 'The page or response headers reveal a jQuery version affected by known cross-site scripting vulnerabilities (CVE-2020-11022 / CVE-2020-11023).',
    recommendation: 'Upgrade to a currently supported, patched release and rescan to confirm the version has changed.',
  },
  'fingerprint.version_disclosure': {
    title: 'Response headers disclose technology or version',
    detail: 'Headers such as Server, X-Powered-By, X-AspNet-Version or X-Generator reveal software names or versions, which helps attackers target known weaknesses.',
    recommendation: 'Remove or mask the Server, X-Powered-By, X-AspNet-Version and similar headers to make targeted attacks harder.',
  },
  'forms.password.insecure_transport': {
    title: 'Password field on an unencrypted (HTTP) page',
    detail: 'The page is not served over HTTPS, so passwords entered in its form travel across the network in clear text.',
    recommendation: 'Serve the whole site over HTTPS and permanently redirect http:// to https://.',
  },
  'headers.csp.base_uri': {
    title: 'CSP does not set base-uri',
    detail: 'Without base-uri, an injected <base> tag can rewrite the origin of all relative script URLs, a common way to bypass nonce-based CSPs.',
    recommendation: "Add base-uri 'none' (or 'self').",
  },
  'headers.csp.bypass_host': {
    title: 'CSP allowlist contains bypassable public hosts',
    detail: 'An allowed host serves JSONP endpoints or legacy AngularJS, which attackers can abuse to bypass an allowlist-based CSP.',
    recommendation: "Use a nonce with 'strict-dynamic', or allow only full file paths instead of whole hosts.",
  },
  'headers.coop.missing': {
    title: 'Missing Cross-Origin-Opener-Policy',
    detail: 'The response has no Cross-Origin-Opener-Policy header, so pages opened from or by this site share a browsing context group with it.',
    recommendation: 'Where isolation is needed, set Cross-Origin-Opener-Policy: same-origin (or same-origin-allow-popups if you rely on popups).',
  },
  'headers.cors.permissive': {
    title: 'CORS allows any origin with credentials',
    detail: 'Access-Control-Allow-Origin is * or null while Access-Control-Allow-Credentials is true. This points to a broken origin check and can let other sites read authenticated responses.',
    recommendation: 'Restrict Access-Control-Allow-Origin to an explicit list of trusted origins, and never combine credentials with * or null.',
  },
  'headers.corp.missing': {
    title: 'Missing Cross-Origin-Resource-Policy',
    detail: 'The response has no Cross-Origin-Resource-Policy header, so other sites can embed this resource freely.',
    recommendation: 'For resources that should not be embedded elsewhere, set Cross-Origin-Resource-Policy: same-origin (or same-site).',
  },
  'headers.csp.missing': {
    title: 'Missing Content-Security-Policy header',
    detail: 'The response has no Content-Security-Policy header, so the browser has no policy to limit script execution and other resource loading.',
    recommendation: "Add a CSP based on default-src 'self' and gradually remove unsafe-inline.",
  },
  'headers.csp.object_src': {
    title: "CSP does not set object-src 'none'",
    detail: "object-src (or the default-src fallback) is not 'none', or neither is set, so plugin content such as <object> and <embed> is not restricted.",
    recommendation: "Add object-src 'none'.",
  },
  'headers.csp.report_only': {
    title: 'CSP is Report-Only and not enforced',
    detail: 'The response only has Content-Security-Policy-Report-Only: the browser reports violations but does not block anything.',
    recommendation: 'After confirming the reports show no false positives, send the same policy in the Content-Security-Policy header.',
  },
  'headers.csp.script_unrestricted': {
    title: 'CSP does not restrict script sources',
    detail: 'The policy has no script-src and no default-src to fall back on, so scripts from any origin can run.',
    recommendation: "Add default-src 'self', or a nonce-based script-src 'nonce-...' 'strict-dynamic'.",
  },
  'headers.csp.unsafe_eval': {
    title: "CSP script-src allows 'unsafe-eval'",
    detail: 'The policy allows eval() and new Function(), so string-based code injection can execute.',
    recommendation: "Remove 'unsafe-eval'. If a framework needs it, use 'wasm-unsafe-eval' or update the framework build configuration.",
  },
  'headers.csp.unsafe_inline': {
    title: "CSP script-src allows 'unsafe-inline'",
    detail: "script-src contains 'unsafe-inline' without a nonce or hash, so injected inline scripts run and the CSP cannot stop XSS.",
    recommendation: "Use nonces or hashes. Browsers ignore 'unsafe-inline' when a nonce or hash is present, so it can stay for legacy browsers.",
  },
  'headers.csp.wildcard_source': {
    title: 'CSP script sources are too broad',
    detail: 'script-src contains a wildcard or a bare scheme such as https:, data: or blob:, which allows scripts from most origins or from data URLs.',
    recommendation: "List only the sources actually needed, or use a nonce with 'strict-dynamic'.",
  },
  'headers.frame.missing': {
    title: 'Missing X-Frame-Options header',
    detail: 'The response has neither X-Frame-Options nor a CSP frame-ancestors directive, so the page can be framed by other sites (clickjacking).',
    recommendation: 'Set X-Frame-Options: DENY or a CSP frame-ancestors directive to prevent clickjacking.',
  },
  'headers.hsts.short': {
    title: 'HSTS max-age is too short',
    detail: 'The Strict-Transport-Security max-age is below the recommended minimum of 180 days.',
    recommendation: 'Raise max-age to 15552000 (180 days) or more, and confirm the includeSubDomains setting fits your needs.',
  },
  'headers.hsts.no_subdomains': {
    title: 'HSTS does not cover subdomains',
    detail: 'Strict-Transport-Security has no includeSubDomains, so subdomains can still be downgraded to HTTP, which can be used to steal or overwrite cookies of the parent domain.',
    recommendation: 'Once every subdomain supports HTTPS, add includeSubDomains to the HSTS header.',
  },
  'headers.hsts.not_preload_ready': {
    title: 'HSTS does not meet the preload requirements',
    detail: "To be added to the browsers' HSTS preload list the header needs max-age of at least one year, includeSubDomains and preload.",
    recommendation: 'Meet the requirements and submit the domain at hstspreload.org if you want first-visit protection; otherwise this can be ignored.',
  },
  'headers.nosniff.missing': {
    title: 'Missing X-Content-Type-Options header',
    detail: 'The response has no X-Content-Type-Options header, so browsers may guess (sniff) the content type.',
    recommendation: 'Set X-Content-Type-Options: nosniff.',
  },
  'headers.permissions.missing': {
    title: 'Missing Permissions-Policy header',
    detail: 'The response has no Permissions-Policy header, so unused browser features remain available to the page and embedded content.',
    recommendation: 'Use Permissions-Policy to disable browser features you do not need, such as camera and geolocation.',
  },
  'headers.referrer.missing': {
    title: 'Missing Referrer-Policy header',
    detail: 'The response has no Referrer-Policy header, so full URLs may leak to other sites through the Referer header.',
    recommendation: 'Set Referrer-Policy: strict-origin-when-cross-origin to reduce URL information leakage.',
  },
  'headers.xss_protection.legacy': {
    title: 'Deprecated X-XSS-Protection header',
    detail: 'X-XSS-Protection is enabled. Modern browsers have removed the filter, and the old XSS auditor in legacy browsers can itself be abused.',
    recommendation: 'Set X-XSS-Protection: 0 (or remove the header) and rely on Content-Security-Policy instead.',
  },
  'redirect.chain': {
    title: 'Redirect chain is too long',
    detail: 'The request passes through more than two redirects before reaching the final URL.',
    recommendation: 'Shorten the redirect chain to reduce latency and maintenance cost.',
  },
  'redirect.http_not_upgraded': {
    title: 'HTTP does not redirect to HTTPS',
    detail: 'The http:// version of the site does not answer with a 301, 302, 307 or 308 redirect to the same site over https.',
    recommendation: 'Permanently redirect port 80 to the matching https:// URL (301 or 308) and send HSTS on the HTTPS responses.',
  },
  'redirect.downgrade': {
    title: 'HTTPS redirects to HTTP',
    detail: 'The HTTPS URL redirects to an unencrypted HTTP URL, exposing traffic to eavesdropping and tampering.',
    recommendation: 'Fix the redirect rules and enable HSTS to prevent downgrade attacks.',
  },
  'redirect.http_served_in_clear': {
    title: 'HTTP version serves content in clear text',
    detail: 'The http:// version answers with content instead of a redirect, so pages and cookies can be read or modified on the network.',
    recommendation: 'Stop serving content on port 80, redirect to https:// instead, and enable HSTS.',
  },
  'tls.cert.sha1_signature': {
    title: 'Certificate uses a weak signature algorithm',
    detail: 'The server certificate is signed with SHA-1 or MD5. Practical collision attacks exist and browsers stopped trusting such certificates long ago.',
    recommendation: 'Reissue the certificate with SHA-256 or stronger (most CAs do this by default).',
  },
  'tls.cert.expired': {
    title: 'TLS certificate is invalid or expired',
    detail: 'The server certificate is invalid or past its expiry date, so browsers will show security errors or refuse to connect.',
    recommendation: 'Renew the certificate and confirm that automatic renewal works.',
  },
  'tls.cert.expiring': {
    title: 'TLS certificate is expiring soon',
    detail: 'The server certificate expires within 30 days.',
    recommendation: 'Renew the certificate and confirm that automatic renewal works.',
  },
  'tls.cert.hostname': {
    title: 'TLS certificate hostname mismatch',
    detail: 'The certificate subject alternative names do not include the requested host.',
    recommendation: 'Reissue the certificate so it covers this host.',
  },
  'tls.chain.incomplete': {
    title: 'Incomplete certificate chain (missing intermediate)',
    detail: 'The server did not send the full set of intermediate certificates during the handshake; some browsers, mobile devices and API clients will fail to connect.',
    recommendation: 'Configure the server with the full chain (fullchain), including all intermediate certificates.',
  },
  'tls.chain.untrusted': {
    title: 'Certificate is not trusted',
    detail: 'The certificate cannot be chained to a trusted root, which is common with self-signed certificates.',
    recommendation: "Use a certificate issued by a publicly trusted CA (for example Let's Encrypt).",
  },
  'tls.cipher.no-forward-secrecy': {
    title: 'Cipher suites without forward secrecy accepted',
    detail: 'The server negotiates or accepts cipher suites that lack forward secrecy; if the private key leaks, previously recorded traffic can be decrypted.',
    recommendation: 'Enable only ECDHE or DHE key exchange suites, or upgrade to TLS 1.3.',
  },
  'tls.cipher.weak': {
    title: 'Weak cipher suites accepted',
    detail: 'The server negotiates or accepts weak cipher suites such as 3DES, which have publicly known attacks (for example SWEET32).',
    recommendation: 'Enable only AEAD suites (AES-GCM, ChaCha20-Poly1305) and disable 3DES, RC4, NULL and EXPORT.',
  },
  'tls.key.small': {
    title: 'RSA key is too short',
    detail: 'The certificate uses an RSA key smaller than 2048 bits, which is no longer enough to resist modern attacks.',
    recommendation: 'Reissue the certificate with an RSA key of at least 2048 bits (3072 recommended) or an ECDSA P-256 key.',
  },
  'tls.mixed_content.active': {
    title: 'HTTPS page loads scripts, frames or styles over HTTP',
    detail: 'Active content is loaded with http:// on an HTTPS page. Browsers block it, and an attacker who intercepts it can tamper with the whole page.',
    recommendation: 'Change the URLs to https:// (or relative URLs), or add upgrade-insecure-requests to the CSP.',
  },
  'tls.mixed_content.passive': {
    title: 'HTTPS page loads images or media over HTTP',
    detail: 'Images or audio/video are loaded with http:// on an HTTPS page; they can be eavesdropped or replaced, and browsers show an insecure-content warning.',
    recommendation: 'Change the URLs to https:// (or relative URLs), or add upgrade-insecure-requests to the CSP.',
  },
  'tls.protocol.legacy': {
    title: 'Server still accepts legacy TLS (1.0/1.1)',
    detail: 'A handshake using TLS 1.0 or 1.1 succeeded. These protocols are deprecated and may be exposed to downgrade attacks.',
    recommendation: 'Set the minimum TLS version to 1.2 (1.3 recommended) on the reverse proxy or server and disable TLS 1.0 and 1.1.',
  },
  'tls.protocol.no-tls13': {
    title: 'TLS 1.3 is not supported',
    detail: 'The server does not accept TLS 1.3, which offers faster handshakes and allows only forward-secret AEAD cipher suites.',
    recommendation: 'Enable TLS 1.3 on the reverse proxy or server.',
  },
}

// S6：內建入門模板（Nuclei 安全子集）。與固定路徑探測（.env、.git/config、.DS_Store、server-status、
// actuator/env、phpinfo）不重複，並且都比對回應內容，減少「回 200 的自訂 404 頁」誤報。
export const STARTER_TEMPLATES: readonly string[] = [
`id: svn-entries-exposure
info:
  name: Subversion metadata exposed
  severity: medium
  description: The .svn/entries file is publicly readable and can reveal source paths and history.
  reference: [https://owasp.org/www-project-web-security-testing-guide/]
  tags: exposure,vcs
http:
  - method: GET
    path: ["{{RootURL}}/.svn/entries"]
    matchers-condition: and
    matchers:
      - type: status
        status: [200]
      - type: regex
        regex: ["^(dir|file|\\\\d+)\\\\s*$"]
      - type: word
        part: header
        words: ["text/html"]
        negative: true`,
`id: wordpress-config-backup
info:
  name: WordPress configuration backup exposed
  severity: critical
  description: A backup copy of wp-config.php is downloadable and contains database credentials.
  tags: exposure,wordpress,backup
http:
  - method: GET
    path: ["{{RootURL}}/wp-config.php.bak", "{{RootURL}}/wp-config.php~", "{{RootURL}}/wp-config.php.save"]
    matchers-condition: and
    matchers:
      - type: status
        status: [200]
      - type: word
        words: ["DB_PASSWORD", "DB_USER"]
        condition: and`,
`id: htpasswd-exposure
info:
  name: .htpasswd file exposed
  severity: high
  description: The .htpasswd file is readable and contains user names with password hashes.
  tags: exposure,apache
http:
  - method: GET
    path: ["{{RootURL}}/.htpasswd"]
    matchers-condition: and
    matchers:
      - type: status
        status: [200]
      - type: regex
        regex: ["^[A-Za-z0-9._-]+:[$]?[A-Za-z0-9./$]{10,}"]`,
`id: sftp-config-exposure
info:
  name: Editor SFTP configuration exposed
  severity: high
  description: A VS Code / Sublime SFTP configuration with server credentials is publicly readable.
  tags: exposure,config
http:
  - method: GET
    path: ["{{RootURL}}/.vscode/sftp.json", "{{RootURL}}/sftp-config.json"]
    matchers-condition: and
    matchers:
      - type: status
        status: [200]
      - type: word
        words: ['"host"', '"password"']
        condition: and`,
`id: crossdomain-wildcard
info:
  name: Permissive crossdomain.xml
  severity: medium
  description: crossdomain.xml allows any domain, letting Flash/Silverlight content on other sites read authenticated responses.
  tags: misconfiguration,cors
http:
  - method: GET
    path: ["{{RootURL}}/crossdomain.xml"]
    matchers-condition: and
    matchers:
      - type: status
        status: [200]
      - type: regex
        regex: ["<allow-access-from[^>]+domain=.[*]."]`,
`id: elmah-log-exposure
info:
  name: ELMAH error log exposed
  severity: medium
  description: The ASP.NET ELMAH error log is publicly accessible and can leak stack traces, cookies and request data.
  tags: exposure,aspnet
http:
  - method: GET
    path: ["{{RootURL}}/elmah.axd"]
    matchers-condition: and
    matchers:
      - type: status
        status: [200]
      - type: word
        words: ["Error Log for"]`,
`id: openapi-spec-exposure
info:
  name: API specification publicly readable
  severity: info
  description: An OpenAPI / Swagger document is public. This is often intended, but it maps every endpoint for attackers; confirm it should be public.
  tags: exposure,api
http:
  - method: GET
    path: ["{{RootURL}}/swagger.json", "{{RootURL}}/openapi.json", "{{RootURL}}/v2/api-docs"]
    matchers-condition: and
    matchers:
      - type: status
        status: [200]
      - type: regex
        regex: ['"(swagger|openapi)"\\\\s*:\\\\s*"[0-9]']`,
`id: security-txt-missing
info:
  name: No security.txt
  severity: info
  description: The site does not publish /.well-known/security.txt (RFC 9116), so researchers have no documented way to report vulnerabilities.
  reference: [https://www.rfc-editor.org/rfc/rfc9116]
  tags: disclosure
http:
  - method: GET
    path: ["{{RootURL}}/.well-known/security.txt"]
    matchers:
      - type: word
        words: ["Contact:"]
        case-insensitive: true
        negative: true`,
]

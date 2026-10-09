# Public directory submission readiness

Version 0.6.2 is a local Codex package prepared against the [official submission fields](https://developers.openai.com/plugins/deploy/submission#manifest-fields). It is not approved or certified by OpenAI.

Prepared: English listing metadata, subtitle within 30 characters, publisher huaxiaolong, 256×256 original SVG logo, 64×64 composer icons, English skill, five positive and three negative test cases, Chinese listing translation, privacy/terms/support drafts, dependency notices, and an allowlisted ZIP build.

Before submitting:

- Supply and publish real HTTPS `interface.websiteURL`, `supportURL`, `privacyPolicyURL`, and `termsOfServiceURL`. No placeholder domains are placed in the manifest.
- Supply an accessible `extensions.com.openai.review.demo_recording_url` after recording the real desktop workflow. The localhost preview contains simulated model results and is not an acceptance video.
- Complete developer identity verification in the OpenAI dashboard and confirm the publisher matches huaxiaolong.
- Run all five positive and three negative cases in the actual desktop plugin and record results. Included test cases are review scenarios, not claims of completed acceptance testing.
- Confirm that the public submission channel can accept this local stdio MCP package. The documented MCP onboarding asks for a URL/domain challenge. This package declares a local command and has no hosted HTTPS MCP endpoint. That remains an unresolved distribution blocker; it is not bypassed by declaring the plugin skills-only or adding a dummy server.
- Review and publish the policy drafts with the publisher's real contact details. Verify all public pages identify the same publisher and are reachable.

Commands:

```sh
npm run build
npm run submission:check
npm run package:draft
npm run package:release
```

`submission:check` fails while required information is missing. `package:draft` produces an explicitly named draft ZIP and readiness report even when external prerequisites are missing. `package:release` refuses when the local checks identify blockers. A passing local check still does not prove URL reachability, developer verification, endpoint review, marketplace approval, or native desktop acceptance.

The ZIP includes only runtime files, icons, the skill, public-facing documentation, and licenses. It excludes source test fixtures, localhost previews, screenshots with local paths, node_modules, caches, and personal configuration. Marketplace registration remains a separate Git distribution route; it is not official directory approval.

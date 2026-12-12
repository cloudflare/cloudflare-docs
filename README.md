# Cloudflare Developer Documentation

Welcome to the open-source repository for all [Cloudflare's Documentation](https://developers.cloudflare.com/).

To learn how to contribute, visit the [Cloudflare Style Guide](https://developers.cloudflare.com/style-guide/contributions/).

## Local error-page regression checks

Run `pnpm run test:error-observability` when changing the error-page observability callout or agent copy button. This runs the actual 520–524 MDX pages and shared partial through the Astro test renderer, and checks prompt context, consistent count-based monitoring guidance, dashboard text, inline links, optional recommendations, and copy success, failure, and retry feedback.

The checks use the existing Vitest suites and require no Cloudflare credentials or running preview server. They also run as part of the normal test suite. They do not verify browser clipboard permissions, dashboard access, monitor creation, or notification delivery.

## License and Legal Notices

Except as otherwise noted, Cloudflare and any contributors grant you a license to the Cloudflare Developer Documentation and other content in this repository under the [Creative Commons Attribution 4.0 International Public License](https://creativecommons.org/licenses/by/4.0/legalcode), see the [LICENSE file](https://github.com/cloudflare/cloudflare-docs/blob/production/LICENSE), and grant you a license to any code in the repository under the [MIT License](https://opensource.org/licenses/MIT), see the [LICENSE-CODE file](https://github.com/cloudflare/cloudflare-docs/blob/production/LICENSE-CODE).

Cloudflare products and services referenced in the documentation may be either trademarks or registered trademarks of Cloudflare in the United States and/or other countries. The licenses for this project do not grant you rights to use any Cloudflare names, logos, or trademarks. Cloudflare's general trademark guidelines can be found at [https://www.cloudflare.com/trademark/](https://www.cloudflare.com/trademark/).
Cloudflare and any contributors reserve all other rights, whether under their respective copyrights, patents, or trademarks, whether by implication, estoppel, or otherwise.

We may use AI tools to help us review technical documentation, pull requests and other issues submitted to our public GitHub page in order to identify and correct mistakes and other inconsistencies in our developer documentation. Please refrain from sharing any personal information in your submissions.

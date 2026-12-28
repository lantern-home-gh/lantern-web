# docker/playwright.Dockerfile: the browser server for the E2E tests (docker-compose.test.yml). The tests run in the
# `test` service and drive these browsers over a WebSocket, so the test image needs no browsers of its own.

# The official Playwright image: Chromium, Firefox, and WebKit with the system libraries they need. Its version must
# equal @playwright/test in package.json, or the test runner and the server refuse to connect;
# scripts/playwright-version.test.ts checks that.
FROM mcr.microsoft.com/playwright:v1.63.0-noble

# The image has the browsers but not the Playwright package, which provides the server; install the same version.
# NPM_CONFIG_UPDATE_NOTIFIER stops npm from checking for its own updates.
ENV NPM_CONFIG_UPDATE_NOTIFIER=false
RUN npm install --global playwright@1.63.0 && npm cache clean --force

USER pwuser
WORKDIR /home/pwuser
# All interfaces, so the `test` service can connect. The test network is internal, so nothing else can.
CMD ["playwright", "run-server", "--port", "3000", "--host", "0.0.0.0"]

#!/bin/sh
# Xcode Cloud runs this right after cloning, before it resolves packages and builds.
# The web bundle (App/public), capacitor.config.json and config.xml are made by `npx cap sync` and are gitignored,
# so build the app's copy of the game and sync it into the Xcode project here (as `npm run ios` does locally).
set -e

# Node, as CI uses (Xcode Cloud images come with Homebrew)
export HOMEBREW_NO_INSTALL_CLEANUP=1 HOMEBREW_NO_AUTO_UPDATE=1
brew install node@22
export PATH="$(brew --prefix node@22)/bin:$PATH"
node --version

cd "$CI_PRIMARY_REPOSITORY_PATH"
npm ci
npm run build:app
npx cap sync ios

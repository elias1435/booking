# Push Luxe Golf Lethbridge to GitHub from your Mac

Repository: https://github.com/elias1435/booking

## Terminal method

Download `booking-nextjs-source.zip` to Downloads. Keep the filename unchanged. Sign into GitHub on your Mac using an existing Git credential setup or GitHub CLI (`gh auth login`, choose GitHub.com, HTTPS and browser login). If you do not use command-line authentication, use the GitHub Desktop method below.

Run:

```sh
mkdir -p ~/Projects
cd ~/Projects
git clone https://github.com/elias1435/booking.git
cd booking
unzip ~/Downloads/booking-nextjs-source.zip
git add .
git commit -m "Build Luxe Golf Lethbridge booking system"
git push -u origin main
```

An empty-repository warning on clone is expected for the current empty repository. If `~/Projects/booking` already exists, use that checkout or another new directory; do not delete existing work. If Git requests commit identity, set your own `git config user.name` and `git config user.email` in that repository and rerun the commit.

The ZIP contains the source files, package-lock.json, .gitignore, .env.example and .github/workflows/ci.yml. Do not upload node_modules, .next or a real .env file. The included .gitignore excludes these.

## GitHub Desktop method

1. Sign into GitHub Desktop as elias1435.
2. Choose File > Clone Repository > URL and enter https://github.com/elias1435/booking.git.
3. Extract the ZIP. Copy its contents into the cloned repository folder, including hidden .github, .gitignore and .env.example entries. In Finder, Command+Shift+Period shows hidden files.
4. Open the repository in GitHub Desktop and review Changes.
5. Enter “Build Luxe Golf Lethbridge booking system” as the summary, then Commit to main and Publish branch / Push origin.
6. Refresh the GitHub repository and check that package.json, app, lib and README.md appear at the repository root.

## Hostinger and future updates

Connect Hostinger's Node.js Web App to elias1435/booking, branch main. Follow README.md for build/start settings, MySQL, SMTP and credentials. Turn on deployment for new commits using your Hostinger GitHub integration.

Future local changes: `git add .`, `git commit -m "Describe the change"`, then `git push`.

For ChatGPT to push requested changes directly, its GitHub connection needs write access to this repository. The prior connection returned 403 “Resource not accessible by integration.” Reconnect/adjust the GitHub connection to grant the required repository access, then ask ChatGPT to verify by pushing the prepared update. Authenticating Git on your Mac does not automatically authenticate ChatGPT.

References:
- https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github?platform=mac
- https://docs.github.com/en/desktop/adding-and-cloning-repositories/cloning-and-forking-repositories-from-github-desktop

# Welcome to your Convex + Next.js app

This is a [Convex](https://convex.dev/) project created with [`npm create convex`](https://www.npmjs.com/package/create-convex).

After the initial setup (<2 minutes) you'll have a working full-stack app using:

- Convex as your backend (database, server logic)
- [React](https://react.dev/) as your frontend (web page interactivity)
- [Next.js](https://nextjs.org/) for optimized web hosting and page routing
- [Tailwind](https://tailwindcss.com/) and [shadcn/ui](https://ui.shadcn.com/) for building great looking accessible UI fast

## Get started

If you just cloned this codebase and didn't use `npm create convex`, run:

```
npm install
npm run dev
```

If you're reading this README on GitHub and want to use this template, run:

```
npm create convex@latest -- -t nextjs-shadcn
```

## Hướng dẫn quản trị

Xem [docs/ADMIN.md](docs/ADMIN.md): biến môi trường, cách đưa code lên, tạo dữ liệu mẫu, xem log lỗi và quản lý kho ảnh.

## Environment variables

Before the build works, set your environment variables:

1. Copy the template: `cp .env.example .env.local`
2. Fill in `NEXT_PUBLIC_CONVEX_URL` with your Convex deployment URL. If you run `npx convex dev`, Convex writes this line for you.
3. Set the Convex auth variables in the Convex dashboard: open your deployment, then **Settings → Environment Variables**. Add `AUTH_GOOGLE_CLIENT_ID`, `AUTH_GOOGLE_CLIENT_SECRET`, and optionally `SITE_URL`, `ADMIN_EMAIL`, `TURNSTILE_SECRET_KEY`.

`.env.example` lists every variable with a short note. `.env.local` is git-ignored. Never commit real keys.

## Protect `main` with CI

The workflow in `.github/workflows/ci.yml` runs typecheck, lint and tests on every push and pull request. To stop a failing change from reaching `main`, turn on branch protection:

1. Open the repo on GitHub, then **Settings → Branches → Add branch protection rule**.
2. Set **Branch name pattern** to `main`.
3. Turn on **Require status checks to pass before merging**.
4. Search for the check named **Typecheck, lint, test** and select it.
5. Save.

The check name appears in the list only after the workflow has run at least once. Push a commit first if the list is empty.

## Learn more

To learn more about developing your project with Convex, check out:

- The [Tour of Convex](https://docs.convex.dev/get-started) for a thorough introduction to Convex principles.
- The rest of [Convex docs](https://docs.convex.dev/) to learn about all Convex features.
- [Stack](https://stack.convex.dev/) for in-depth articles on advanced topics.

## Join the community

Join thousands of developers building full-stack apps with Convex:

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

# Check out our [Next.js deployment documentation](https://nextjs.org/docs/deployment) for more details.

- Join the [Convex Discord community](https://convex.dev/community) to get help in real-time.
- Follow [Convex on GitHub](https://github.com/convex/), star and contribute to the open-source implementation of Convex.

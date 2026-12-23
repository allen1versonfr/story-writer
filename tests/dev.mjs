// Runs the app on port 3100 with its own data, so trying things out never touches real stories.
process.env.STORY_DATA_DIR = "data/test";
process.argv = [process.argv[0], "next", "dev", "-H", "127.0.0.1", "-p", "3100"];
await import("next/dist/bin/next");

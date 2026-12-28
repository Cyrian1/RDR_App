process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/rdr_test";
process.env.KEYS_DATABASE_URL = process.env.TEST_KEYS_DATABASE_URL ?? "postgres://postgres@localhost:5432/rdr_test_keys";
process.env.MASTER_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.APP_ORIGIN = "https://test.local";
process.env.OPEN_HOURS = "0-24";

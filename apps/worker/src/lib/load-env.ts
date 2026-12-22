import dotenv from "dotenv";
import { withNeonConnectTimeout } from "./db-startup.js";

/** .env を優先して読み込む（シェルに残った古いキーで上書きされないようにする） */
dotenv.config({ override: true });

// Neon の起動待ちに備え、接続設定は worker の実行時にのみ変更する。
if (process.env.DATABASE_URL) {
  process.env.DATABASE_URL = withNeonConnectTimeout(process.env.DATABASE_URL);
}

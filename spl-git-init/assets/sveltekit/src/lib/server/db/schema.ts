import { index, pgTable, serial, text, timestamp, varchar, vector } from "drizzle-orm/pg-core";

/**
 * This file is the source of truth for the database schema.
 * Never hand-edit the database. Change this, then run `bun run db:push`.
 */

export const users = pgTable(
	"users",
	{
		id: serial("id").primaryKey(),
		email: varchar("email", { length: 255 }).notNull().unique(),
		name: varchar("name", { length: 255 }).notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(table) => [index("users_email_idx").on(table.email)],
);

/**
 * Example of the stack's vector pattern. Delete it if this project has no
 * retrieval layer. Dimension 1536 matches OpenAI text-embedding-3-small;
 * use 768 for local sentence-transformers.
 */
export const documents = pgTable(
	"documents",
	{
		id: serial("id").primaryKey(),
		content: text("content").notNull(),
		embedding: vector("embedding", { dimensions: 1536 }),
		createdAt: timestamp("created_at").defaultNow().notNull(),
	},
	(table) => [index("documents_embedding_idx").using("hnsw", table.embedding.op("vector_cosine_ops"))],
);

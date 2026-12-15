import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** Ordered column on the singleton kanban board. */
export const kanbanColumns = sqliteTable("kanban_columns", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  position: integer("position").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

/** Card inside a column; `position` is contiguous from 0 within that column. */
export const kanbanCards = sqliteTable("kanban_cards", {
  id: text("id").primaryKey(),
  columnId: text("column_id")
    .notNull()
    .references(() => kanbanColumns.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  position: integer("position").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

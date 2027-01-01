export const pageSize = 20;

export function pagination(value: unknown = "1") {
  if (typeof value !== "string" || !/^[1-9]\d{0,5}$/.test(value)) return;
  const page = Number(value);
  return { page, skip: (page - 1) * pageSize, take: pageSize };
}

export const newestFirst = [{ createdAt: "desc" }, { id: "desc" }] as const;

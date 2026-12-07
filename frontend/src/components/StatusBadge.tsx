import type { Status } from "../api";

export const STATUS_LABEL: Record<Status, string> = {
  wishlist: "Wishlist", applied: "Applied", screening: "Screening", interview: "Interview",
  offer: "Offer", rejected: "Rejected", ghosted: "Ghosted",
};

export default function StatusBadge({ status }: { status: Status }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABEL[status]}</span>;
}

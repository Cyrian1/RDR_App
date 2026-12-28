import { Visitor } from "../components/Visitor";
import { env } from "../server/env";
import { hours, isOpen } from "../server/hours";

export default function Page() {
  return <Visitor siteName={env.siteName} exitUrl={env.exitUrl} initial={{ open: isOpen(), hours: hours(), user: null, chat: null }} />;
}

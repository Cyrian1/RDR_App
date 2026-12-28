import { StaffApp } from "../../components/StaffApp";
import { env } from "../../server/env";

export default function Page() {
  return <StaffApp siteName={env.siteName} />;
}

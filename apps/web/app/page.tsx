import { LandingDetails } from "@/components/landing-details"
import { SiteFooter } from "@/components/site-footer"
import { Workbench } from "@/components/workbench"

export default function Page() {
  return (
    <>
      <Workbench>
        <LandingDetails />
      </Workbench>
      <SiteFooter />
    </>
  )
}

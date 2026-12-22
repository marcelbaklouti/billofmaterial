import { Button } from "@workspace/ui/components/button"
import type { Metadata } from "next"
import Link from "next/link"

import { MessagePage } from "@/components/message-page"

export const metadata: Metadata = { title: "Page not found" }

export default function NotFound() {
  return (
    <MessagePage
      title="This part is missing."
      description="There is no page at this address. Start from the beginning and take a project apart instead."
    >
      <Button asChild variant="primary">
        <Link href="/">Go to the start page</Link>
      </Button>
    </MessagePage>
  )
}

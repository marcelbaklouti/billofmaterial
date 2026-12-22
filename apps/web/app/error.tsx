"use client"

import { Button } from "@workspace/ui/components/button"
import { useEffect } from "react"

import { MessagePage } from "@/components/message-page"

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <MessagePage
      title="Something came loose."
      description="The page stopped working. Your project was not stored anywhere, so nothing is lost. Load the page again and repeat the last step."
    >
      <Button variant="primary" onClick={reset}>
        Load again
      </Button>
    </MessagePage>
  )
}

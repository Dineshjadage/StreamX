export function uploadStatus(video) {
  switch (video.source?.state) {
    case 'QUEUED': return 'Queued for processing';
    case 'PROCESSING': return 'Processing';
    case 'FAILED': return 'Processing failed. Check the MP4 and upload it again.';
    case 'READY': return video.approved ? 'Approved' : video.revision ? 'Withheld' : 'Awaiting approval';
    default: return 'Source unavailable';
  }
}

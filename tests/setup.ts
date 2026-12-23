if (process.channel) {
  // Vitest owns this channel, so unref must not let an idle worker exit.
  process.channel.unref = () => undefined;
}

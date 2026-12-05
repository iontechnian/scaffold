**D8. Files are stored outside the database**, content-addressed by sha256, behind a `BlobStore` interface: filesystem now, S3-compatible later. The database keeps metadata and the hash (docs.md §3).

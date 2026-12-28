import os
import tempfile

# Never touch the real key, the real database or the network.
os.environ.update(SARVAM_API_KEY="test", PENDY_DB=os.path.join(tempfile.mkdtemp(), "t.db"), PENDY_SECRET="test", BREVO_API_KEY="", UPSTASH_REDIS_REST_URL="")

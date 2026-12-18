import hashlib
import hmac
import time
from typing import Generator, Optional
from fastapi import Depends, HTTPException, Query, Request, status
from fastapi.security import OAuth2PasswordBearer
from jose import jwt, JWTError
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.security import ALGORITHM
from app.db.database import SessionLocal
from app.db.models import User
from app.schemas import TokenPayload

oauth2_scheme = OAuth2PasswordBearer(tokenUrl=f"{settings.API_V1_STR}/auth/login")

def get_db() -> Generator:
    try:
        db = SessionLocal()
        yield db
    finally:
        db.close()

def get_current_user(
    db: Session = Depends(get_db), token: str = Depends(oauth2_scheme)
) -> User:
    try:
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[ALGORITHM]
        )
        token_data = TokenPayload(**payload)
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Could not validate credentials",
        )
    user = db.query(User).filter(User.id == token_data.sub).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return user

credentials_exception = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Could not validate credentials",
    headers={"WWW-Authenticate": "Bearer"},
)

# How long a signed media URL stays usable. Browsers cannot attach an
# Authorization header to a <video src> / <img src> request, so on those two
# routes the credential has to travel inside the URL.
MEDIA_TOKEN_TTL_SECONDS = 6 * 3600


def _media_signature(payload: str) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), payload.encode(), hashlib.sha256).hexdigest()[:32]


def create_media_token(user_id: int) -> str:
    """Sign a playback token for one user, shaped uid.exp.sig."""
    exp = int(time.time()) + MEDIA_TOKEN_TTL_SECONDS
    payload = f"{user_id}.{exp}"
    return f"{payload}.{_media_signature(payload)}"


def media_token_user_id(token: str) -> Optional[int]:
    """The user id behind a token, or None when it is forged or expired."""
    try:
        uid_s, exp_s, signature = token.split(".")
    except ValueError:
        return None
    if not uid_s.isdigit() or not exp_s.isdigit() or int(exp_s) < time.time():
        return None
    expected = _media_signature(f"{uid_s}.{exp_s}")
    if not hmac.compare_digest(expected.encode(), signature.encode()):
        return None
    return int(uid_s)


def get_current_active_media_user(
    request: Request,
    db: Session = Depends(get_db),
    mt: Optional[str] = Query(None, description="playback token minted by the video API"),
) -> User:
    """Accepts the usual Bearer header or a signed ?mt= token.

    The token only identifies the caller. Every route that uses it still checks
    that the row belongs to this user, so a valid token cannot fetch somebody
    else's render.
    """
    if mt:
        user_id = media_token_user_id(mt)
        if user_id is not None:
            user = db.query(User).filter(User.id == user_id).first()
            if user and user.is_active:
                return user
    header = request.headers.get("Authorization", "")
    if header.lower().startswith("bearer "):
        user = get_current_user(db=db, token=header[7:].strip())
        if user.is_active:
            return user
    raise credentials_exception


def get_current_active_user(
    current_user: User = Depends(get_current_user),
) -> User:
    if not current_user.is_active:
        raise HTTPException(status_code=400, detail="Inactive user")
    return current_user

def get_current_active_admin(
    current_user: User = Depends(get_current_user),
) -> User:
    if not current_user.is_admin:
        raise HTTPException(
            status_code=400, detail="The user doesn't have enough privileges"
        )
    return current_user

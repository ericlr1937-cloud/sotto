#include <stdbool.h>

bool SottoMicrophoneIsAuthorized(void);
void SottoRequestMicrophoneAccess(void (^_Nonnull completion)(bool));

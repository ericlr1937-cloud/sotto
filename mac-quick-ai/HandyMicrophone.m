#import "HandyMicrophone.h"
#import <AVFoundation/AVCaptureDevice.h>

bool SottoMicrophoneIsAuthorized(void) {
    return [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio] == AVAuthorizationStatusAuthorized;
}

void SottoRequestMicrophoneAccess(void (^completion)(bool)) {
    [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL granted) {
        completion(granted);
    }];
}

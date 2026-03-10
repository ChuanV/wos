function getSecondsToNextMinute() {
    const now = new Date();
    const currentSeconds = now.getSeconds();
    const currentMilliseconds = now.getMilliseconds();
    const totalMsToNextMinute = (60 - currentSeconds) * 1000 - currentMilliseconds;
    return totalMsToNextMinute;
}
module.exports = {
    getSecondsToNextMinute
};

